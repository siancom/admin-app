import { useEffect, useRef, useState } from 'react';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';

const MAX_RECORD_SEC = 120;

const pickSupportedMimeType = () => {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/aac',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
};

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

export function useChatVoiceTools({
  storage,
  roomId,
  senderTag = 'admin',
  getInputText,
  setInputText,
  onSendVoice, // async ({ audioUrl, durationSec }) => void
  onError,
}) {
  // Speech-to-Text state
  const [isDictating, setIsDictating] = useState(false);
  const [dictationLang, setDictationLang] = useState('th-TH');
  const recognitionRef = useRef(null);
  const baseTextRef = useRef('');

  // Voice Message Recording state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [uploadingVoice, setUploadingVoice] = useState(false);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const startTsRef = useRef(0);
  const cancelledRef = useRef(false);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition || null
      : null;

  const stopDictation = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsDictating(false);
  };

  const toggleDictation = () => {
    if (isDictating) {
      stopDictation();
      return;
    }
    if (!SpeechRecognitionCtor) {
      onError?.('เบราว์เซอร์นี้ยังไม่รองรับการแปลงเสียงพูดเป็นข้อความ แนะนำใช้ปุ่มส่งข้อความเสียงแทนค่ะ');
      return;
    }
    try {
      const rec = new SpeechRecognitionCtor();
      rec.lang = dictationLang;
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;

      const existing = String(getInputText?.() || '').trim();
      baseTextRef.current = existing;

      rec.onstart = () => setIsDictating(true);
      rec.onresult = (event) => {
        let finalStr = '';
        let interimStr = '';
        for (let i = 0; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) finalStr += piece;
          else interimStr += piece;
        }
        const spoken = `${finalStr}${interimStr}`.trim();
        const combined = baseTextRef.current ? `${baseTextRef.current} ${spoken}` : spoken;
        setInputText?.(combined);
      };
      rec.onerror = (event) => {
        if (event.error === 'not-allowed') {
          onError?.('กรุณาอนุญาตการใช้ไมโครโฟนเพื่อพูดแปลงเป็นข้อความค่ะ');
        } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
          onError?.('ไม่สามารถรับเสียงพูดได้ในขณะนี้: ' + event.error);
        }
        setIsDictating(false);
      };
      rec.onend = () => {
        setIsDictating(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = rec;
      rec.start();
    } catch (err) {
      setIsDictating(false);
      onError?.('ไม่สามารถเริ่มฟังเสียงพูดได้: ' + (err?.message || err));
    }
  };

  const cleanupRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    setIsRecordingVoice(false);
    setRecordingSec(0);
  };

  const startVoiceRecording = async () => {
    if (isRecordingVoice || uploadingVoice) return;
    if (isDictating) stopDictation();
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onError?.('อุปกรณ์นี้ไม่รองรับการอัดข้อความเสียงในเบราว์เซอร์');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      cancelledRef.current = false;

      const mimeType = pickSupportedMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const wasCancelled = cancelledRef.current;
        const durationSec = Math.max(1, Math.round((Date.now() - startTsRef.current) / 1000));
        const usedType = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: usedType });
        chunksRef.current = [];
        cleanupRecording();

        if (wasCancelled || blob.size < 200) return;

        setUploadingVoice(true);
        try {
          let audioUrl = '';
          if (storage && roomId) {
            try {
              const ext = usedType.includes('mp4') ? 'm4a' : usedType.includes('ogg') ? 'ogg' : 'webm';
              const path = `chat_audio/${roomId}/${senderTag}_${Date.now()}.${ext}`;
              const sRef = storageRef(storage, path);
              await uploadBytes(sRef, blob, { contentType: usedType });
              audioUrl = await getDownloadURL(sRef);
            } catch (uploadErr) {
              if (blob.size <= 450 * 1024) {
                audioUrl = await blobToDataUrl(blob);
              } else {
                throw uploadErr;
              }
            }
          } else if (blob.size <= 450 * 1024) {
            audioUrl = await blobToDataUrl(blob);
          }

          if (audioUrl) {
            await onSendVoice?.({ audioUrl, durationSec });
          }
        } catch (err) {
          onError?.('ส่งข้อความเสียงไม่สำเร็จ: ' + (err?.message || err));
        } finally {
          setUploadingVoice(false);
        }
      };

      startTsRef.current = Date.now();
      setRecordingSec(0);
      setIsRecordingVoice(true);
      recorder.start();

      timerRef.current = setInterval(() => {
        const sec = Math.floor((Date.now() - startTsRef.current) / 1000);
        setRecordingSec(sec);
        if (sec >= MAX_RECORD_SEC && recorderRef.current?.state === 'recording') {
          recorderRef.current.stop();
        }
      }, 250);
    } catch (err) {
      cleanupRecording();
      onError?.('กรุณาอนุญาตการใช้ไมโครโฟนเพื่ออัดข้อความเสียงค่ะ');
    }
  };

  const stopAndSendVoice = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      cancelledRef.current = false;
      recorderRef.current.stop();
    }
  };

  const cancelVoiceRecording = () => {
    cancelledRef.current = true;
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    } else {
      cleanupRecording();
    }
  };

  // Cleanup on unmount or room switch
  useEffect(() => {
    return () => {
      stopDictation();
      cancelledRef.current = true;
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupRecording();
    };
  }, [roomId]);

  return {
    speechSupported: Boolean(SpeechRecognitionCtor),
    isDictating,
    dictationLang,
    setDictationLang,
    toggleDictation,
    stopDictation,
    isRecordingVoice,
    recordingSec,
    uploadingVoice,
    startVoiceRecording,
    stopAndSendVoice,
    cancelVoiceRecording,
  };
}
