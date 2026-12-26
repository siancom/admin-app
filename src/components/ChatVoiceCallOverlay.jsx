import React, { useEffect, useRef, useState } from 'react';
import { Phone, PhoneIncoming, PhoneOff, Mic, MicOff, Volume2 } from 'lucide-react';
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
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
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
      [523.25, 659.25].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.16);
        gain.gain.setValueAtTime(0.001, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.16 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.26);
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
 * Real-time WebRTC Voice Call Controller + Floating Call Banner
 * Works seamlessly between AdminChatCenter (role="admin") and ChatDrawer (role="customer").
 */
export default function ChatVoiceCallOverlay({
  db,
  roomId,
  role = 'admin', // 'admin' | 'customer'
  myName = 'IRIS',
  peerName = 'คู่สนทนา',
  startCallTrigger = 0, // increment to initiate a call
  onCallLogged, // (summaryText) => void
  onError,
}) {
  const [callState, setCallState] = useState('idle'); // idle | calling | incoming | connected
  const [callDocData, setCallDocData] = useState(null);
  const [muted, setMuted] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteAudioRef = useRef(null);
  const unsubCandidatesRef = useRef(null);
  const stopRingRef = useRef(null);
  const lastTriggerRef = useRef(startCallTrigger);
  const callStartTsRef = useRef(0);
  const callStateRef = useRef('idle');

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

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
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    setMuted(false);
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

  const attachLocalAndRemote = async (pc) => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    localStreamRef.current = stream;
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    const remoteStream = new MediaStream();
    pc.ontrack = (event) => {
      event.streams[0]?.getTracks().forEach((track) => remoteStream.addTrack(track));
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        remoteAudioRef.current.play().catch(() => {});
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

  const startOutgoingCall = async () => {
    if (!db || !roomId || callStateRef.current !== 'idle') return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      onError?.('เบราว์เซอร์นี้ไม่รองรับการโทรเสียงผ่านแอป กรุณาใช้ปุ่มโทรเบอร์โทรศัพท์แทนค่ะ');
      return;
    }
    try {
      setCallState('calling');
      await clearCandidates('callerCandidates');
      await clearCandidates('calleeCandidates');

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;
      await attachLocalAndRemote(pc);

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
      onError?.('ไม่สามารถเริ่มสายโทรได้ (กรุณาอนุญาตการใช้ไมโครโฟน): ' + (err?.message || err));
    }
  };

  // Trigger outgoing call from parent button
  useEffect(() => {
    if (startCallTrigger > lastTriggerRef.current) {
      lastTriggerRef.current = startCallTrigger;
      startOutgoingCall();
    }
  }, [startCallTrigger]);

  const handleAcceptCall = async () => {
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

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcRef.current = pc;
      await attachLocalAndRemote(pc);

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
      onError?.('รับสายไม่สำเร็จ (กรุณาอนุญาตการใช้ไมโครโฟน): ' + (err?.message || err));
    }
  };

  const handleHangUp = async (shouldLog = true) => {
    const prevState = callStateRef.current;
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
      if (prevState === 'connected') {
        onCallLogged(`📞 สิ้นสุดการสนทนาเสียง (${fmtCallDuration(duration)})`);
      } else if (prevState === 'calling') {
        onCallLogged('📞 ยกเลิกการโทรเสียง');
      } else if (prevState === 'incoming') {
        onCallLogged('📞 ปฏิเสธสายเรียกเข้า');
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

  if (callState === 'idle') {
    return <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />;
  }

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
            {callState === 'incoming' ? <PhoneIncoming size={18} /> : callState === 'connected' ? <Volume2 size={18} /> : <Phone size={18} />}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-black truncate">
              {callState === 'incoming'
                ? `${callDocData?.callerName || peerName} กำลังโทรหาคุณ...`
                : callState === 'calling'
                ? `กำลังโทรหา ${peerName}...`
                : `กำลังสนทนาเสียงกับ ${peerName}`}
            </div>
            <div className="text-[11px] text-amber-300 font-bold">
              {callState === 'connected'
                ? `🟢 เชื่อมต่อแล้ว • ${fmtCallDuration(elapsedSec)}`
                : callState === 'incoming'
                ? '🔔 สายสนทนาเสียงผ่านแชท IRIS (ฟรี)'
                : '⏳ รออีกฝั่งกดรับสาย...'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {callState === 'incoming' && (
            <button
              type="button"
              onClick={handleAcceptCall}
              className="px-3.5 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white text-xs font-black flex items-center gap-1.5 shadow-md cursor-pointer"
            >
              <Phone size={14} /> รับสาย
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
