import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, Volume2 } from 'lucide-react';

const WAVE_BARS = [35, 65, 90, 50, 80, 100, 60, 40, 85, 70, 95, 55, 75, 45, 85, 60, 50, 70, 40, 60];

const fmtSec = (s) => {
  const n = Math.max(0, Math.round(Number(s) || 0));
  const m = Math.floor(n / 60);
  const rem = n % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
};

export default function ChatVoiceAudioBubble({ audioUrl, durationSec = 0, isMine = false }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(Number(durationSec) || 0);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalDuration(audio.duration);
      }
    };
    const onEnded = () => {
      setPlaying(false);
      setCurrentTime(0);
    };
    const onPause = () => setPlaying(false);
    const onPlay = () => setPlaying(true);

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoaded);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('play', onPlay);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoaded);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('play', onPlay);
    };
  }, [audioUrl]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !audioUrl) return;
    try {
      if (playing) {
        audio.pause();
      } else {
        // Pause any other playing chat voice note
        document.querySelectorAll('audio[data-iris-voice="1"]').forEach((el) => {
          if (el !== audio && !el.paused) el.pause();
        });
        await audio.play();
      }
    } catch (err) {
      console.warn('Audio play error:', err?.message);
    }
  };

  const progress = totalDuration > 0 ? Math.min(1, currentTime / totalDuration) : 0;

  const handleSeek = (idx) => {
    const audio = audioRef.current;
    if (!audio || !totalDuration) return;
    const ratio = (idx + 0.5) / WAVE_BARS.length;
    audio.currentTime = ratio * totalDuration;
    setCurrentTime(audio.currentTime);
  };

  return (
    <div className="flex items-center gap-2.5 min-w-[200px] sm:min-w-[230px] py-0.5">
      <audio ref={audioRef} src={audioUrl} preload="metadata" data-iris-voice="1" />
      <button
        type="button"
        onClick={togglePlay}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 cursor-pointer ${
          isMine
            ? 'bg-amber-400 text-[#090e2c] hover:bg-amber-300'
            : 'bg-[#0f1b4c] text-amber-300 hover:bg-[#16215a]'
        }`}
        aria-label={playing ? 'หยุดเล่นเสียง' : 'เล่นข้อความเสียง'}
      >
        {playing ? <Pause size={15} className="fill-current" /> : <Play size={15} className="fill-current ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex items-center gap-[2.5px] h-6">
          {WAVE_BARS.map((h, i) => {
            const active = i / WAVE_BARS.length <= progress;
            return (
              <button
                key={i}
                type="button"
                onClick={() => handleSeek(i)}
                className="flex-1 h-full flex items-center justify-center cursor-pointer"
                aria-label="กรอเสียง"
              >
                <span
                  style={{ height: `${Math.max(22, h)}%` }}
                  className={`w-full rounded-full transition-colors ${
                    active
                      ? isMine
                        ? 'bg-amber-300'
                        : 'bg-[#0f1b4c]'
                      : isMine
                      ? 'bg-white/30'
                      : 'bg-slate-300'
                  }`}
                />
              </button>
            );
          })}
        </div>
        <div className={`flex items-center justify-between text-[10px] font-bold ${isMine ? 'text-blue-200' : 'text-slate-500'}`}>
          <span className="flex items-center gap-1">
            <Volume2 size={10} /> ข้อความเสียง
          </span>
          <span>
            {playing || currentTime > 0 ? `${fmtSec(currentTime)} / ` : ''}
            {fmtSec(totalDuration)}
          </span>
        </div>
      </div>
    </div>
  );
}
