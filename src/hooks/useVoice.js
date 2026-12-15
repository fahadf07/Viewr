import { useCallback, useEffect, useRef, useState } from 'react';
import { socket } from '../lib/socket.js';

const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };

/**
 * Peer-to-peer voice chat (WebRTC audio). The server only relays signaling messages.
 *
 * One side is the deterministic "caller" (lower client id) so the two peers never both
 * create offers (no glare). Either person can join voice first; the other can listen
 * without a microphone until they join too.
 */
export function useVoice({ meId, me, partner }) {
  const [active, setActive] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [peerState, setPeerState] = useState('new'); // new | connecting | connected | failed | closed

  const pcRef = useRef(null);
  const streamRef = useRef(null);
  const audioRef = useRef(null);
  const pendingIce = useRef([]);
  const activeRef = useRef(false);
  const partnerId = partner?.id ?? null;
  const partnerVoice = !!partner?.voice && !!partner?.connected;
  const meVoice = !!me?.voice;
  const isCaller = partnerId ? meId < partnerId : false;

  const ensureAudioEl = useCallback(() => {
    if (!audioRef.current) {
      const a = document.createElement('audio');
      a.autoplay = true;
      a.setAttribute('playsinline', '');
      a.style.display = 'none';
      document.body.appendChild(a);
      audioRef.current = a;
    }
    return audioRef.current;
  }, []);

  const closePc = useCallback(() => {
    const pc = pcRef.current;
    pcRef.current = null;
    pendingIce.current = [];
    if (pc) {
      pc.ontrack = pc.onicecandidate = pc.onnegotiationneeded = pc.onconnectionstatechange = null;
      try { pc.close(); } catch { /* already closed */ }
    }
    if (audioRef.current) audioRef.current.srcObject = null;
    setPeerState('closed');
  }, []);

  const attachLocalTrack = useCallback(() => {
    const pc = pcRef.current;
    const track = streamRef.current?.getAudioTracks()[0] ?? null;
    if (!pc) return;
    const tr = pc.getTransceivers()[0];
    if (tr) {
      tr.direction = 'sendrecv';
      tr.sender.replaceTrack(track).catch(() => {});
    }
  }, []);

  const ensurePc = useCallback(() => {
    if (pcRef.current) return pcRef.current;
    const pc = new RTCPeerConnection(ICE);
    pcRef.current = pc;
    window.__pc = pc; // handy for debugging and tests
    setPeerState('connecting');

    pc.onicecandidate = (e) => {
      if (e.candidate) socket.emit('rtc:signal', { candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => {
      const a = ensureAudioEl();
      a.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      a.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pcRef.current === pc) setPeerState(pc.connectionState);
    };
    if (isCaller) {
      pc.addTransceiver('audio', { direction: 'sendrecv' });
      attachLocalTrack();
      pc.onnegotiationneeded = async () => {
        try {
          await pc.setLocalDescription(await pc.createOffer());
          socket.emit('rtc:signal', { description: pc.localDescription.toJSON() });
        } catch (err) {
          setError(err.message);
        }
      };
    }
    return pc;
  }, [attachLocalTrack, ensureAudioEl, isCaller]);

  // Incoming signaling
  useEffect(() => {
    const onSignal = async ({ description, candidate }) => {
      try {
        if (description) {
          if (description.type === 'offer') {
            const pc = ensurePc();
            await pc.setRemoteDescription(description);
            attachLocalTrack(); // our mic (if any) rides on the matched transceiver
            await pc.setLocalDescription(await pc.createAnswer());
            socket.emit('rtc:signal', { description: pc.localDescription.toJSON() });
            for (const c of pendingIce.current.splice(0)) await pc.addIceCandidate(c).catch(() => {});
          } else if (pcRef.current) {
            await pcRef.current.setRemoteDescription(description);
            for (const c of pendingIce.current.splice(0)) await pcRef.current.addIceCandidate(c).catch(() => {});
          }
        } else if (candidate) {
          const pc = pcRef.current;
          if (pc?.remoteDescription) await pc.addIceCandidate(candidate).catch(() => {});
          else pendingIce.current.push(candidate);
        }
      } catch (err) {
        setError(err.message);
      }
    };
    socket.on('rtc:signal', onSignal);
    return () => socket.off('rtc:signal', onSignal);
  }, [ensurePc, attachLocalTrack]);

  // Whenever either side's voice status changes, rebuild the connection from scratch.
  useEffect(() => {
    closePc();
    if (!partnerId || !partner?.connected) return;
    if (activeRef.current || partnerVoice) ensurePc();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partnerVoice, partnerId, partner?.connected, meVoice]);

  // Keep the server's view of our voice status in sync (also after a reconnect).
  useEffect(() => {
    if (active !== meVoice) socket.emit('voice:set', { on: active });
  }, [active, meVoice]);

  const stopLocal = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const join = useCallback(async () => {
    setError('');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Voice needs a secure (https or localhost) page.');
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      activeRef.current = true;
      setMuted(false);
      setActive(true);
      ensureAudioEl().play?.().catch(() => {});
    } catch (err) {
      setError(
        err.name === 'NotAllowedError'
          ? 'Microphone access was blocked. Allow it in your browser to use voice.'
          : err.message || 'Could not start voice.',
      );
    }
  }, [ensureAudioEl]);

  const leave = useCallback(() => {
    activeRef.current = false;
    setActive(false);
    setMuted(false);
    stopLocal();
  }, [stopLocal]);

  const toggleMute = useCallback(() => {
    const track = streamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMuted(!track.enabled);
  }, []);

  // cleanup on unmount
  useEffect(
    () => () => {
      closePc();
      stopLocal();
      audioRef.current?.remove();
      audioRef.current = null;
      socket.emit('voice:set', { on: false });
    },
    [closePc, stopLocal],
  );

  return { active, muted, error, peerState, partnerVoice, join, leave, toggleMute, clearError: () => setError('') };
}
