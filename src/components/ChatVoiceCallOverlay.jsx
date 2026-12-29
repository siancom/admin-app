import React, { useEffect, useRef, useState } from 'react';
import {
  Phone,
  PhoneIncoming,
  PhoneOff,
  Mic,
  MicOff,
  Volume2,
  Video,
  VideoOff,
  SwitchCamera,
  Camera,
  Minimize2,
  Maximize2,
  Sparkles,
} from 'lucide-react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

const ICE_SERVERS = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
        'stun:stun3.l.google.com:19302',
        'stun:stun4.l.google.com:19302',
      ],
    },
  ],
};

const fmtCallDuration = (sec) => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

function startRingtone() {
  let stopped = false;
  let timerId = null;
  let ctx = null;
  const playPulse = () => {
    if (stopped) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!ctx) ctx = new AudioCtx();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const now = ctx.currentTime;
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.14);
        gain.gain.setValueAtTime(0.001, now + idx * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.14);
        osc.stop(now + idx * 0.14 + 0.26);
      });
    } catch {
      // ignore autoplay blocks
    }
    timerId = setTimeout(playPulse, 1800);
  };
  playPulse();
  return () => {
    stopped = true;
    if (timerId) clearTimeout(timerId);
    if (ctx) ctx.close().catch(() => {});
  };
}

/**
 * Real-time WebRTC Voice & HD Video Consultation Call Controller
 * Works seamlessly between AdminChatCenter (role="admin") and ChatDrawer (role="customer").
 * Supports:
 * - Voice call & HD Video skin consultation call
 * - Front / Rear camera switching mid-call (replaceTrack)
 * - Camera on/off, Mic mute/unmute
 * - Live skin snapshot capture straight into the chat thread
 * - Minimize video to floating bar so specialist can browse/send products during call
 */
export default function ChatVoiceCallOverlay({
  db,
  roomId,
  role = 'admin', // 'admin' | 'customer'
  myName = 'IRIS',
  peerName = 'คู่สนทนา',
  startCallTrigger = 0, // increment to initiate a voice call
  startVideoCallTrigger = 0, // increment to initiate a video call
  onCallLogged, // (summaryText) => void
  onCaptureSnapshot, // async (blob) => void
  onError,
}) {
  const [callState, setCallState] = useState('idle'); // idle | calling | incoming | connected
  const [callType, setCallType] = useState('audio'); // audio | video
  const [callDocData, setCallDocData] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [facingMode, setFacingMode] = useState('user'); // 'user' | 'environment'
  const [minimized, setMinimized] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const localVideoRef = useRef(null);
  const unsubCandidatesRef = useRef(null);
  const stopRingRef = useRef(null);
  const lastTriggerRef = useRef(startCallTrigger);
  const lastVideoTriggerRef = useRef(startVideoCallTrigger);
  const callStartTsRef = useRef(0);
  const callStateRef = useRef('idle');
  const callTypeRef = useRef('audio');

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    callTypeRef.current = callType;
  }, [callType]);

  // Re-attach video streams whenever video UI expands/renders
  useEffect(() => {
    if (callType !== 'video' || callState === 'idle') return;
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
        localVideoRef.current.play().catch(() => {});
      }
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteStreamRef.current;
        remoteVideoRef.current.play().catch(() => {});
      }
    }
  }, [callState, callType, minimized, hasRemoteVideo]);

  const cleanupPeer = () => {
    if (stopRingRef.current) {
      stopRingRef.current();
      stopRingRef.current = null;
    }
    if (unsubCandidatesRef.current) {
      unsubCandidatesRef.current();
      unsubCandidatesRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.ontrack = null;
        pcRef.current.onicecandidate = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    setMuted(false);
    setCameraOff(false);
    setMinimized(false);
    setHasRemoteVideo(false);
    setElapsedSec(0);
    callStartTsRef.current = 0;
  };

  // Timer when connected
  useEffect(() => {
    if (callState !== 'connected') return undefined;
    if (!callStartTsRef.current) callStartTsRef.current = Date.now();
    const id = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - callStartTsRef.current) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [callState]);

  // Listen to active call document in this room
  useEffect(() => {
    if (!db || !roomId) {
      cleanupPeer();
      setCallState('idle');
      return undefined;
    }
    const callDocRef = doc(db, 'chat_rooms', roomId, 'calls', 'active');
    const unsub = onSnapshot(
      callDocRef,
      async (snap) => {
        if (!snap.exists()) {
          if (callStateRef.current !== 'idle') {
            cleanupPeer();
            setCallState('idle');
          }
          setCallDocData(null);
          return;
        }
        const data = snap.data();
        setCallDocData(data);

        // Ignore stale calls older than 2 minutes when still ringing
        const ageMs = data.createdAtMs ? Date.now() - data.createdAtMs : 0;
        if (data.status === 'ringing' && ageMs > 120000) {
          return;
        }

        if (data.status === 'ended' || data.status === 'rejected') {
          if (callStateRef.current !== 'idle') {
            cleanupPeer();
            setCallState('idle');
          }
          return;
        }

        // Incoming call from the other side
        if (data.status === 'ringing' && data.callerRole !== role && callStateRef.current === 'idle') {
          setCallType(data.callType === 'video' ? 'video' : 'audio');
          setCallState('incoming');
          if (!stopRingRef.current) stopRingRef.current = startRingtone();
          return;
        }

        // Caller receives answer from callee
        if (
          data.status === 'answered' &&
          data.callerRole === role &&
          data.answer &&
          pcRef.current &&
          !pcRef.current.currentRemoteDescription
        ) {
          try {
            if (stopRingRef.current) {
              stopRingRef.current();
              stopRingRef.current = null;
            }
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.answer));
            setCallState('connected');
          } catch (err) {
            console.warn('Set remote answer error:', err?.message);
          }
        }
      },
      (err) => console.warn('Call listener:', err?.message)
    );

    return () => {
      unsub();
      cleanupPeer();
      setCallState('idle');
    };
  }, [db, roomId, role]);

  const clearCandidates = async (subName) => {
    try {
      const snap = await getDocs(collection(db, 'chat_rooms', roomId, 'calls', 'active', subName));
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    } catch {
      // ignore
    }
  };

  const getMediaStream = async (wantVideo, facing = 'user') => {
    if (!wantVideo) {
      return navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
    } catch {
      // Fallback to basic video constraints
      return navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    }
  };

  const attachLocalAndRemote = async (pc, wantVideo) => {
    const stream = await getMediaStream(wantVideo, facingMode);
    localStreamRef.current = stream;
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    if (wantVideo && localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
      localVideoRef.current.play().catch(() => {});
    }

    const remoteStream = new MediaStream();
    remoteStreamRef.current = remoteStream;
    pc.ontrack = (event) => {
      const incoming = event.streams?.[0];
      if (incoming) {
        incoming.getTracks().forEach((track) => {
          if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
            remoteStream.addTrack(track);
          }
          if (track.kind === 'video') {
            setHasRemoteVideo(true);
          }
        });
      } else if (event.track) {
        remoteStream.addTrack(event.track);
        if (event.track.kind === 'video') {
          setHasRemoteVideo(true);
        }
      }

      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        remoteAudioRef.current.play().catch(() => {});
      }
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        remoteVideoRef.current.play().catch(() => {});
      }
    };
    pc.onconnectionstatechange = () => {
      if (['disconnected', 'failed', 'closed'].includes(pc.connectionState)) {
        if (callStateRef.current === 'connected') {
          handleHangUp(false);
        }
      }
    };
  };

  const startOutgoingCall = async (mode = 'audio') => {
    if (!db || !roomId || callStateRef.current !== 'idle') return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      onError?.('เบราว์เซอร์นี้ไม่รองรับการโทร/วิดีโอคอลผ่านแอป กรุณาเปิดผ่าน Chrome หรือ Safari ค่ะ');
      return;
    }
    const wantVideo = mode === 'video';
    try {
      setCallType(wantVideo ? 'video' : 'audio');
      setMinimized(false);
      setCallState('calling');
      await clearCandidates('callerCandidates');
      await clearCandidates('calleeCandidates');

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;
      await attachLocalAndRemote(pc, wantVideo);

      const callerCandCol = collection(db, 'chat_rooms', roomId, 'calls', 'active', 'callerCandidates');
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          addDoc(callerCandCol, e.candidate.toJSON()).catch(() => {});
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const callDocRef = doc(db, 'chat_rooms', roomId, 'calls', 'active');
      await setDoc(callDocRef, {
        status: 'ringing',
        callType: wantVideo ? 'video' : 'audio',
        callerRole: role,
        callerName: myName,
        offer: { type: offer.type, sdp: offer.sdp },
        answer: null,
        createdAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });

      // Listen for callee ICE candidates
      const calleeCandCol = collection(db, 'chat_rooms', roomId, 'calls', 'active', 'calleeCandidates');
      unsubCandidatesRef.current = onSnapshot(calleeCandCol, (snap) => {
        snap.docChanges().forEach((chg) => {
          if (chg.type === 'added' && pcRef.current) {
            pcRef.current.addIceCandidate(new RTCIceCandidate(chg.doc.data())).catch(() => {});
          }
        });
      });
    } catch (err) {
      cleanupPeer();
      setCallState('idle');
      onError?.(
        wantVideo
          ? 'ไม่สามารถเปิดกล้องวิดีโอคอลได้ (กรุณาอนุญาตการใช้กล้องและไมโครโฟน): ' + (err?.message || err)
          : 'ไม่สามารถเริ่มสายโทรได้ (กรุณาอนุญาตการใช้ไมโครโฟน): ' + (err?.message || err)
      );
    }
  };

  // Trigger outgoing voice call from parent button
  useEffect(() => {
    if (startCallTrigger > lastTriggerRef.current) {
      lastTriggerRef.current = startCallTrigger;
      startOutgoingCall('audio');
    }
  }, [startCallTrigger]);

  // Trigger outgoing video call from parent button
  useEffect(() => {
    if (startVideoCallTrigger > lastVideoTriggerRef.current) {
      lastVideoTriggerRef.current = startVideoCallTrigger;
      startOutgoingCall('video');
    }
  }, [startVideoCallTrigger]);

  const handleAcceptCall = async (acceptWithVideo = null) => {
    if (!db || !roomId) return;
    try {
      if (stopRingRef.current) {
        stopRingRef.current();
        stopRingRef.current = null;
      }
      const callDocRef = doc(db, 'chat_rooms', roomId, 'calls', 'active');
      const snap = await getDoc(callDocRef);
      const data = snap.data();
      if (!data?.offer) {
        setCallState('idle');
        return;
      }

      const incomingIsVideo = data.callType === 'video';
      const wantVideo = acceptWithVideo !== null ? acceptWithVideo : incomingIsVideo;
      setCallType(incomingIsVideo ? 'video' : 'audio');
      setCameraOff(incomingIsVideo && !wantVideo);
      setMinimized(false);

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;
      await attachLocalAndRemote(pc, wantVideo);

      const calleeCandCol = collection(db, 'chat_rooms', roomId, 'calls', 'active', 'calleeCandidates');
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          addDoc(calleeCandCol, e.candidate.toJSON()).catch(() => {});
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await setDoc(
        callDocRef,
        {
          status: 'answered',
          answer: { type: answer.type, sdp: answer.sdp },
          answeredAtMs: Date.now(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      const callerCandCol = collection(db, 'chat_rooms', roomId, 'calls', 'active', 'callerCandidates');
      unsubCandidatesRef.current = onSnapshot(callerCandCol, (cSnap) => {
        cSnap.docChanges().forEach((chg) => {
          if (chg.type === 'added' && pcRef.current) {
            pcRef.current.addIceCandidate(new RTCIceCandidate(chg.doc.data())).catch(() => {});
          }
        });
      });

      setCallState('connected');
    } catch (err) {
      cleanupPeer();
      setCallState('idle');
      onError?.('รับสายไม่สำเร็จ (กรุณาอนุญาตการใช้กล้องและไมโครโฟน): ' + (err?.message || err));
    }
  };

  const handleHangUp = async (shouldLog = true) => {
    const prevState = callStateRef.current;
    const wasVideo = callTypeRef.current === 'video';
    const duration = callStartTsRef.current ? Math.max(1, Math.floor((Date.now() - callStartTsRef.current) / 1000)) : 0;
    cleanupPeer();
    setCallState('idle');

    if (db && roomId) {
      try {
        const callDocRef = doc(db, 'chat_rooms', roomId, 'calls', 'active');
        await setDoc(
          callDocRef,
          {
            status: prevState === 'incoming' ? 'rejected' : 'ended',
            endedAtMs: Date.now(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch {
        // ignore
      }
    }

    if (shouldLog && onCallLogged) {
      const icon = wasVideo ? '📹' : '📞';
      const label = wasVideo ? 'วิดีโอคอลตรวจผิว' : 'สนทนาเสียง';
      if (prevState === 'connected') {
        onCallLogged(`${icon} สิ้นสุดการ${label} (${fmtCallDuration(duration)})`);
      } else if (prevState === 'calling') {
        onCallLogged(`${icon} ยกเลิกการ${label}`);
      } else if (prevState === 'incoming') {
        onCallLogged(`${icon} ปฏิเสธสาย${label}เรียกเข้า`);
      }
    }
  };

  const toggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMuted(next);
  };

  const toggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !cameraOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCameraOff(next);
  };

  const switchCamera = async () => {
    if (!pcRef.current || !localStreamRef.current) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newVideoStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { exact: nextFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      }).catch(() =>
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: nextFacing },
          audio: false,
        })
      );

      const newVideoTrack = newVideoStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const sender = pcRef.current.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender) {
        await sender.replaceTrack(newVideoTrack);
      }

      const oldTracks = localStreamRef.current.getVideoTracks();
      oldTracks.forEach((t) => {
        localStreamRef.current.removeTrack(t);
        t.stop();
      });
      localStreamRef.current.addTrack(newVideoTrack);

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
        localVideoRef.current.play().catch(() => {});
      }
      setFacingMode(nextFacing);
      setCameraOff(false);
    } catch (err) {
      onError?.('สลับกล้องไม่สำเร็จ (อุปกรณ์อาจมีกล้องเดียว): ' + (err?.message || err));
    }
  };

  const handleCaptureSkinSnapshot = async () => {
    if (!onCaptureSnapshot || capturing) return;
    const targetVideo =
      remoteVideoRef.current && remoteVideoRef.current.readyState >= 2
        ? remoteVideoRef.current
        : localVideoRef.current;
    if (!targetVideo || !targetVideo.videoWidth) {
      onError?.('ยังไม่พบภาพวิดีโอสำหรับบันทึก กรุณารอสักครู่ค่ะ');
      return;
    }
    setCapturing(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = targetVideo.videoWidth;
      canvas.height = targetVideo.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(targetVideo, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
      if (blob) {
        await onCaptureSnapshot(blob);
      }
    } catch (err) {
      onError?.('บันทึกภาพจากวิดีโอไม่สำเร็จ: ' + (err?.message || err));
    } finally {
      setCapturing(false);
    }
  };

  if (callState === 'idle') {
    return <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />;
  }

  const isVideoMode = callType === 'video';

  // Fullscreen / Modal Video Consultation UI (when in video mode and not minimized)
  if (isVideoMode && !minimized && (callState === 'calling' || callState === 'connected')) {
    return (
      <>
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
        <div className="fixed inset-0 z-[150] bg-[#070b1e] text-white flex flex-col animate-in fade-in duration-150">
          {/* Top Bar */}
          <div className="px-4 py-3 bg-gradient-to-b from-black/75 to-transparent flex items-center justify-between gap-2 z-20 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-teal-400 to-emerald-500 flex items-center justify-center shrink-0 shadow-md">
                <Sparkles size={17} className="text-white" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-black truncate flex items-center gap-1.5">
                  <span>{peerName}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-500/25 border border-teal-300/40 text-teal-200 font-bold shrink-0">
                    ตรวจผิวทางไกล HD
                  </span>
                </div>
                <div className="text-[11px] text-amber-300 font-bold">
                  {callState === 'connected'
                    ? `🟢 กำลังวิดีโอคอล • ${fmtCallDuration(elapsedSec)}`
                    : '⏳ กำลังเรียกสายวิดีโอคอล รออีกฝั่งกดรับ...'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
              title="ย่อหน้าต่างเพื่อกลับไปพิมพ์แชทหรือส่งสินค้าแนะนำ"
            >
              <Minimize2 size={14} /> ย่อจอไปแชท
            </button>
          </div>

          {/* Main Video Stage */}
          <div className="flex-1 relative overflow-hidden bg-slate-950 flex items-center justify-center">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`w-full h-full object-cover ${hasRemoteVideo ? 'opacity-100' : 'opacity-0'}`}
            />

            {!hasRemoteVideo && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                <div className="w-20 h-20 rounded-full bg-gradient-to-br from-teal-500/30 to-indigo-500/30 border border-teal-300/40 flex items-center justify-center mb-3 animate-pulse">
                  <Video size={34} className="text-teal-300" />
                </div>
                <div className="text-base font-black text-white">
                  {callState === 'connected' ? `เชื่อมต่อกับ ${peerName} แล้ว` : `กำลังเรียกสาย ${peerName}...`}
                </div>
                <div className="text-xs text-slate-300 mt-1 max-w-xs">
                  {callState === 'connected'
                    ? 'กำลังรอภาพวิดีโอจากอีกฝั่ง (หรืออีกฝั่งกำลังปิดกล้องอยู่)'
                    : 'แนะนำให้อยู่ในที่มีแสงสว่างชัดเจน เพื่อให้ผู้เชี่ยวชาญดูสภาพผิวได้แม่นยำค่ะ ✨'}
                </div>
              </div>
            )}

            {/* Local Self-View PiP */}
            <div className="absolute bottom-4 right-4 w-28 h-40 sm:w-36 sm:h-48 rounded-2xl overflow-hidden bg-slate-900 border-2 border-white/30 shadow-2xl z-20">
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${facingMode === 'user' ? 'scale-x-[-1]' : ''} ${
                  cameraOff ? 'opacity-0' : 'opacity-100'
                }`}
              />
              {cameraOff && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-slate-400 text-[10px] font-bold gap-1">
                  <VideoOff size={18} />
                  <span>ปิดกล้อง</span>
                </div>
              )}
              <span className="absolute bottom-1 left-1.5 text-[9px] font-black bg-black/55 px-1.5 py-0.5 rounded-md text-white/90">
                คุณ ({facingMode === 'user' ? 'กล้องหน้า' : 'กล้องหลัง'})
              </span>
            </div>
          </div>

          {/* Bottom Controls */}
          <div className="px-4 py-4 pb-6 bg-gradient-to-t from-black/90 via-black/75 to-transparent flex items-center justify-center gap-3 sm:gap-4 z-20 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={toggleMute}
              className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                muted ? 'bg-amber-400 text-[#090e2c]' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
              title={muted ? 'เปิดไมโครโฟน' : 'ปิดไมโครโฟน'}
            >
              {muted ? <MicOff size={20} /> : <Mic size={20} />}
            </button>

            <button
              type="button"
              onClick={toggleCamera}
              className={`w-12 h-12 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                cameraOff ? 'bg-amber-400 text-[#090e2c]' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
              title={cameraOff ? 'เปิดกล้อง' : 'ปิดกล้อง'}
            >
              {cameraOff ? <VideoOff size={20} /> : <Video size={20} />}
            </button>

            <button
              type="button"
              onClick={switchCamera}
              className="w-12 h-12 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer transition-colors"
              title="สลับกล้องหน้า / กล้องหลัง (ส่องผิวชัดขึ้น)"
            >
              <SwitchCamera size={20} />
            </button>

            {onCaptureSnapshot && callState === 'connected' && (
              <button
                type="button"
                disabled={capturing}
                onClick={handleCaptureSkinSnapshot}
                className="px-4 h-12 rounded-full bg-teal-500 hover:bg-teal-400 text-white text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer disabled:opacity-60"
                title="จับภาพผิวหน้าส่งเข้าแชทเพื่อใช้วิเคราะห์และเก็บประวัติ"
              >
                <Camera size={17} />
                <span>{capturing ? 'กำลังบันทึก...' : 'จับภาพผิวลงแชท'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleHangUp(true)}
              className="px-5 h-12 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-xs font-black flex items-center gap-1.5 shadow-lg cursor-pointer"
            >
              <PhoneOff size={18} /> วางสาย
            </button>
          </div>
        </div>
      </>
    );
  }

  // Compact Banner UI (for Voice Calls, Incoming Calls, or Minimized Video Calls)
  return (
    <>
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      <div className="bg-gradient-to-r from-[#090e2c] via-[#132263] to-[#0f1b4c] text-white px-4 py-3 border-b border-amber-400/30 flex items-center justify-between gap-3 shrink-0 shadow-lg animate-in fade-in duration-150">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
              callState === 'connected'
                ? 'bg-emerald-500 text-white'
                : 'bg-amber-400 text-[#090e2c] animate-pulse'
            }`}
          >
            {isVideoMode ? (
              <Video size={18} />
            ) : callState === 'incoming' ? (
              <PhoneIncoming size={18} />
            ) : callState === 'connected' ? (
              <Volume2 size={18} />
            ) : (
              <Phone size={18} />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-black truncate">
              {callState === 'incoming'
                ? `${callDocData?.callerName || peerName} กำลัง${isVideoMode ? 'วิดีโอคอล' : 'โทร'}หาคุณ...`
                : callState === 'calling'
                ? `กำลัง${isVideoMode ? 'วิดีโอคอล' : 'โทร'}หา ${peerName}...`
                : `กำลัง${isVideoMode ? 'วิดีโอคอลตรวจผิว' : 'สนทนาเสียง'}กับ ${peerName}`}
            </div>
            <div className="text-[11px] text-amber-300 font-bold">
              {callState === 'connected'
                ? `🟢 เชื่อมต่อแล้ว • ${fmtCallDuration(elapsedSec)}`
                : callState === 'incoming'
                ? isVideoMode
                  ? '📹 วิดีโอคอลปรึกษาดูแลผิวหน้าทางไกล (ฟรี)'
                  : '🔔 สายสนทนาเสียงผ่านแชท IRIS (ฟรี)'
                : '⏳ รออีกฝั่งกดรับสาย...'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
          {callState === 'incoming' && (
            <>
              <button
                type="button"
                onClick={() => handleAcceptCall(isVideoMode)}
                className="px-3.5 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer"
              >
                {isVideoMode ? <Video size={14} /> : <Phone size={14} />}
                {isVideoMode ? 'รับวิดีโอคอล' : 'รับสาย'}
              </button>
              {isVideoMode && (
                <button
                  type="button"
                  onClick={() => handleAcceptCall(false)}
                  className="px-3 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  title="รับสายโดยไม่เปิดกล้องฝั่งเรา"
                >
                  <Phone size={13} /> รับเฉพาะเสียง
                </button>
              )}
            </>
          )}
          {isVideoMode && minimized && (
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="px-3 py-2 rounded-full bg-teal-500 hover:bg-teal-400 text-white text-xs font-black flex items-center gap-1 shadow-md cursor-pointer"
              title="ขยายจอวิดีโอคอล"
            >
              <Maximize2 size={13} /> ขยายจอ
            </button>
          )}
          {callState === 'connected' && (
            <button
              type="button"
              onClick={toggleMute}
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                muted ? 'bg-amber-400 text-[#090e2c]' : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
              title={muted ? 'เปิดไมโครโฟน' : 'ปิดไมโครโฟน'}
            >
              {muted ? <MicOff size={16} /> : <Mic size={16} />}
            </button>
          )}
          <button
            type="button"
            onClick={() => handleHangUp(true)}
            className="px-3.5 py-2 rounded-full bg-rose-500 hover:bg-rose-400 text-white text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer"
          >
            <PhoneOff size={14} /> {callState === 'incoming' ? 'ปฏิเสธ' : 'วางสาย'}
          </button>
        </div>
      </div>
    </>
  );
}
