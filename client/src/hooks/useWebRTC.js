/**
 * ============================================================
 *  useWebRTC — Custom React hook for WebRTC DataChannel
 * ============================================================
 *
 *  Encapsulates ALL WebRTC + Socket.io signaling logic:
 *    • Connecting to the signaling server
 *    • Room joining
 *    • SDP offer / answer exchange
 *    • ICE candidate relay
 *    • RTCDataChannel creation for chat + file transfer
 *
 *  WHY A CUSTOM HOOK?
 *  ──────────────────
 *  React components should describe *what* to render, not *how*
 *  networking works.  By isolating WebRTC into a hook we keep
 *  components simple and the networking logic testable / reusable.
 *
 *  HOW DATACHANNEL DIFFERS FROM WEBSOCKET
 *  ───────────────────────────────────────
 *  • WebSocket: browser ↔ server ↔ browser  (every byte goes
 *    through the server — more latency, more server cost).
 *  • DataChannel: browser ↔ browser  (peer-to-peer — the
 *    server is only used for the initial handshake).
 *
 *  WHY P2P IS EFFICIENT
 *  ────────────────────
 *  After the WebRTC handshake the two browsers talk directly.
 *  The server has zero ongoing bandwidth cost.  Latency drops
 *  because packets don't bounce through a relay.
 * ============================================================
 */

import { useRef, useState, useCallback } from "react";
import { io } from "socket.io-client";

/**
 *  CHUNK_SIZE controls how large each piece of file data is
 *  when sent over the DataChannel.
 *
 *  Why 16 KB?
 *  ──────────
 *  The SCTP layer underneath DataChannels has a maximum message
 *  size (often 256 KB in Chrome, 1 MB in Firefox), but sending
 *  smaller chunks keeps memory use predictable and allows us to
 *  track transfer progress smoothly.
 */
const CHUNK_SIZE = 16 * 1024; // 16 KB
const BUFFER_THRESHOLD = 512 * 1024; // 512 KB back-pressure limit

/**
 *  STUN (Session Traversal Utilities for NAT) helps each peer
 *  discover its public-facing IP address & port so the other
 *  peer can reach it through NAT.
 *
 *  In production you would also add a TURN server as a fallback
 *  for networks where direct connectivity fails.
 */
const RTC_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export default function useWebRTC() {
  // ── Reactive state (drives UI re-renders) ──────────────────
  const [joined, setJoined] = useState(false);
  const [peerJoined, setPeerJoined] = useState(false);
  const [roomName, setRoomName] = useState("");
  const [connectionState, setConnectionState] = useState("idle");
  const [channelOpen, setChannelOpen] = useState(false);
  const [logs, setLogs] = useState([]);
  const [messages, setMessages] = useState([]);
  const [fileLogs, setFileLogs] = useState([]);
  const [sendProgress, setSendProgress] = useState(null); // { done, total } | null
  const [recvProgress, setRecvProgress] = useState(null);

  // ── Refs for mutable objects that shouldn't trigger renders ─
  const socketRef = useRef(null);
  const pcRef = useRef(null);        // RTCPeerConnection
  const dcRef = useRef(null);        // RTCDataChannel
  const roomRef = useRef("");
  const incomingFileRef = useRef(null);
  const isInitiatorRef = useRef(false);

  // ── Logging helper ─────────────────────────────────────────
  const addLog = useCallback((text, type = "") => {
    setLogs((prev) => [
      ...prev,
      { id: crypto.randomUUID(), text, type, time: new Date().toLocaleTimeString() },
    ]);
  }, []);

  const addFileLog = useCallback((text, type = "", link = null) => {
    setFileLogs((prev) => [
      ...prev,
      { id: crypto.randomUUID(), text, type, link, time: new Date().toLocaleTimeString() },
    ]);
  }, []);

  // ════════════════════════════════════════════════════════════
  //  DATA CHANNEL SETUP
  // ════════════════════════════════════════════════════════════

  /**
   *  Configure event handlers on the DataChannel.
   *  DataChannel supports string (JSON chat) and binary (file chunks).
   *  We set binaryType = "arraybuffer" so incoming binary data
   *  arrives as ArrayBuffer objects we can reassemble into a file.
   */
  const setupDataChannel = useCallback(
    (ch) => {
      ch.binaryType = "arraybuffer";

      ch.onopen = () => {
        addLog("DataChannel open — you can chat and share files!", "success");
        setChannelOpen(true);
      };

      ch.onclose = () => {
        addLog("DataChannel closed", "error");
        setChannelOpen(false);
      };

      ch.onerror = (err) => {
        addLog(
          "DataChannel error: " +
            (err.error?.message || err.message || "unknown"),
          "error"
        );
      };

      /**
       *  Incoming messages:
       *    1. JSON "chat"      → display a chat bubble
       *    2. JSON "file-meta" → prepare to receive a file
       *    3. ArrayBuffer      → a chunk of file data
       *    4. JSON "file-end"  → reconstruct the file
       */
      ch.onmessage = (event) => {
        if (typeof event.data === "string") {
          let msg;
          try {
            msg = JSON.parse(event.data);
          } catch {
            return;
          }

          switch (msg.type) {
            case "chat":
              setMessages((prev) => [...prev, { id: crypto.randomUUID(), text: msg.text, who: "peer" }]);
              break;

            case "file-meta":
              incomingFileRef.current = {
                name: msg.name,
                size: msg.size,
                totalChunks: msg.totalChunks,
                received: 0,
                chunks: [],
              };
              addFileLog(
                `Peer shared: ${msg.name} (${formatBytes(msg.size)})`
              );
              setRecvProgress({ done: 0, total: msg.totalChunks });
              break;

            case "file-end": {
              const inc = incomingFileRef.current;
              if (!inc) break;
              const blob = new Blob(inc.chunks);
              const url = URL.createObjectURL(blob);
              addFileLog(
                `Peer file ready: ${inc.name} (${formatBytes(inc.size)})`,
                "success",
                { url, name: inc.name }
              );
              incomingFileRef.current = null;
              setRecvProgress(null);
              break;
            }
          }
        } else {
          // Binary — a file chunk
          const inc = incomingFileRef.current;
          if (!inc) return;
          inc.chunks.push(event.data);
          inc.received++;
          setRecvProgress({ done: inc.received, total: inc.totalChunks });
        }
      };
    },
    [addLog, addFileLog]
  );

  // ════════════════════════════════════════════════════════════
  //  WEBRTC  —  Peer Connection creation
  // ════════════════════════════════════════════════════════════

  /**
   *  WEBRTC FLOW OVERVIEW
   *  ────────────────────
   *  Peer A (initiator)                    Peer B
   *  1. createDataChannel("chat")
   *  2. createOffer()
   *  3. setLocalDescription(offer)
   *  4. ──── offer ───────────────►
   *                                  5. setRemoteDescription(offer)
   *                                  6. createAnswer()
   *                                  7. setLocalDescription(answer)
   *                             ◄──── answer ────
   *  8. setRemoteDescription(answer)
   *
   *  Meanwhile ICE candidates are exchanged in both directions.
   */
  const startWebRTC = useCallback(() => {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    // ── ICE candidate gathering ──────────────────────────────
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socketRef.current.emit("ice-candidate", {
          candidate: event.candidate,
          room: roomRef.current,
        });
      }
    };

    // ── Connection state logging ─────────────────────────────
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      setConnectionState(state);
      switch (state) {
        case "connecting":
          addLog("WebRTC: connecting…");
          break;
        case "connected":
          addLog("WebRTC: connected!", "success");
          break;
        case "disconnected":
          addLog("WebRTC: disconnected", "error");
          setChannelOpen(false);
          break;
        case "failed":
          addLog("WebRTC: connection failed", "error");
          setChannelOpen(false);
          break;
      }
    };

    pc.oniceconnectionstatechange = () => {
      addLog(`ICE state: ${pc.iceConnectionState}`);
    };

    if (isInitiatorRef.current) {
      /**
       *  createDataChannel("chat") opens a named channel.
       *  The receiver gets it via ondatachannel.
       *  We use a single channel for both chat + files,
       *  distinguished by a JSON envelope.
       */
      const dc = pc.createDataChannel("chat");
      dcRef.current = dc;
      setupDataChannel(dc);

      // Create & send SDP offer
      (async () => {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socketRef.current.emit("offer", { offer, room: roomRef.current });
        addLog("Sent SDP offer");
      })();
    } else {
      // Receiver: listen for remote DataChannel
      pc.ondatachannel = (event) => {
        dcRef.current = event.channel;
        setupDataChannel(event.channel);
      };
    }
  }, [addLog, setupDataChannel]);

  // ════════════════════════════════════════════════════════════
  //  JOIN ROOM  (public API)
  // ════════════════════════════════════════════════════════════

  const joinRoom = useCallback(
    (room) => {
      if (!room) return;
      roomRef.current = room;
      setRoomName(room);

      // Connect to signaling server (same origin in production,
      // or Vite proxy during development)
      const socket = io(
        import.meta.env.VITE_SIGNALING_URL || "http://localhost:3000"
      );
      socketRef.current = socket;

      socket.on("connect", () => {
        addLog("Connected to signaling server");
        socket.emit("join-room", room);
      });

      socket.on("room-joined", (name) => {
        addLog(`Joined room "${name}" — waiting for peer…`);
        setJoined(true);
      });

      socket.on("room-full", () => {
        addLog("Room is full (max 2 users). Try another room.", "error");
      });

      /**
       *  "ready" fires when both peers are in the room.
       *  Only one peer must create the offer, otherwise both sides
       *  race to initiate and the DataChannel never opens cleanly.
       */
      socket.on("ready", ({ initiator } = {}) => {
        setPeerJoined(true);
        addLog("Peer joined — starting WebRTC handshake…");
        isInitiatorRef.current = Boolean(initiator);
        if (isInitiatorRef.current) {
          startWebRTC();
        }
      });

      // Receive SDP offer → create answer
      socket.on("offer", async (offer) => {
        addLog("Received SDP offer");
        if (!pcRef.current) startWebRTC();
        await pcRef.current.setRemoteDescription(
          new RTCSessionDescription(offer)
        );
        const answer = await pcRef.current.createAnswer();
        await pcRef.current.setLocalDescription(answer);
        socket.emit("answer", { answer, room: roomRef.current });
        addLog("Sent SDP answer");
      });

      // Receive SDP answer
      socket.on("answer", async (answer) => {
        addLog("Received SDP answer");
        await pcRef.current.setRemoteDescription(
          new RTCSessionDescription(answer)
        );
      });

      // Receive ICE candidate
      socket.on("ice-candidate", async (candidate) => {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          addLog("ICE candidate error: " + err.message, "error");
        }
      });

      // Peer disconnected
      socket.on("peer-disconnected", () => {
        addLog("Peer disconnected", "error");
        setPeerJoined(false);
        setChannelOpen(false);
        if (pcRef.current) {
          pcRef.current.close();
          pcRef.current = null;
        }
        dcRef.current = null;
      });
    },
    [addLog, startWebRTC]
  );

  // ════════════════════════════════════════════════════════════
  //  SEND CHAT MESSAGE  (public API)
  // ════════════════════════════════════════════════════════════

  const sendMessage = useCallback((text) => {
    const dc = dcRef.current;
    if (dc?.readyState !== "open" || !text) return;
    dc.send(JSON.stringify({ type: "chat", text }));
    setMessages((prev) => [...prev, { id: crypto.randomUUID(), text, who: "me" }]);
  }, []);

  // ════════════════════════════════════════════════════════════
  //  SEND FILE  (public API)
  // ════════════════════════════════════════════════════════════

  /**
   *  FILE TRANSFER — CHUNKING LOGIC
   *  ───────────────────────────────
   *  1. Read the entire file into an ArrayBuffer.
   *  2. Send a "file-meta" JSON message (name, size, chunk count).
   *  3. Slice the buffer into 16 KB chunks and send each one.
   *  4. Apply back-pressure: if bufferedAmount > 512 KB, wait.
   *  5. Send "file-end" to signal completion.
   */
  const sendFile = useCallback(
    async (file) => {
      const dc = dcRef.current;
      if (dc?.readyState !== "open" || !file) return;

      addFileLog(`You shared: ${file.name} (${formatBytes(file.size)})`);

      const buffer = await file.arrayBuffer();
      const totalChunks = Math.ceil(buffer.byteLength / CHUNK_SIZE);

      // 1) Announce the file
      dc.send(
        JSON.stringify({
          type: "file-meta",
          name: file.name,
          size: file.size,
          totalChunks,
        })
      );

      // 2) Send chunks with back-pressure
      for (let i = 0; i < totalChunks; i++) {
        const start = i * CHUNK_SIZE;
        const end = Math.min(start + CHUNK_SIZE, buffer.byteLength);
        const chunk = buffer.slice(start, end);

        while (dc.bufferedAmount > BUFFER_THRESHOLD) {
          await new Promise((r) => setTimeout(r, 50));
        }

        dc.send(chunk);
        setSendProgress({ done: i + 1, total: totalChunks });
      }

      // 3) Signal completion
      dc.send(JSON.stringify({ type: "file-end" }));
      addFileLog(`Shared with peer: ${file.name}`, "success");
      setSendProgress(null);
    },
    [addFileLog]
  );

  // ── Return public API ──────────────────────────────────────
  return {
    joinRoom,
    sendMessage,
    sendFile,
    joined,
    peerJoined,
    roomName,
    connectionState,
    channelOpen,
    logs,
    messages,
    fileLogs,
    sendProgress,
    recvProgress,
  };
}

/** Pretty-print byte sizes. */
function formatBytes(bytes) {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return (bytes / Math.pow(1024, i)).toFixed(i > 0 ? 1 : 0) + " " + units[i];
}
