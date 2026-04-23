/**
 * ============================================================
 *  WebRTC Data-Channel Signaling Server
 * ============================================================
 *
 *  WHY DO WE NEED A SERVER AT ALL?
 *  ───────────────────────────────
 *  WebRTC is peer-to-peer, but two browsers can't find each
 *  other on the internet without a little help.  This server
 *  acts as a *signaling* relay:
 *
 *    1. It lets users join a named "room".
 *    2. When Peer A creates an SDP offer, the server forwards
 *       it to Peer B (and vice-versa for the answer).
 *    3. It relays ICE candidates so both peers can discover
 *       the best network path to each other.
 *
 *  Once the WebRTC connection is established the server is
 *  no longer involved in the data flow — all chat messages
 *  and file chunks travel directly between the two browsers.
 *
 *  COMPARISON WITH WEBSOCKET-ONLY CHAT
 *  ────────────────────────────────────
 *  A WebSocket chat routes every message through the server,
 *  which means higher latency and higher server bandwidth
 *  costs.  With WebRTC DataChannels the server only handles
 *  the initial handshake — after that, data flows P2P.
 * ============================================================
 */

const express = require("express");
const http = require("node:http");
const { Server } = require("socket.io");
const path = require("node:path");

// ── Express + HTTP server ────────────────────────────────────
const app = express();
const server = http.createServer(app);

// ── Serve the React build output (client/dist) ───────────────
const staticDir = path.join(__dirname, "..", "client", "dist");
app.use(express.static(staticDir));

// SPA fallback: serve index.html for any non-API route
app.get("*", (_req, res) => {
  res.sendFile(path.join(staticDir, "index.html"));
});

// ── Socket.io — the signaling transport ──────────────────────
const io = new Server(server, {
  cors: { origin: "*" },            // allow any origin during development
  maxHttpBufferSize: 1e8,           // 100 MB — generous for signaling
});

/**
 *  roomUsers keeps track of how many sockets are in each room
 *  so we can enforce the 1-on-1 limit.
 *
 *  Map<roomName, Set<socketId>>
 */
const roomUsers = new Map();

io.on("connection", (socket) => {
  console.log(`[connect]   ${socket.id}`);

  // ────────────────────────────────────────────────────────────
  //  JOIN ROOM
  //  - A user sends { room: "myRoom" }
  //  - We cap each room at 2 users (1-on-1 demo)
  // ────────────────────────────────────────────────────────────
  socket.on("join-room", (roomName) => {
    if (!roomName || typeof roomName !== "string") return;
    const sanitized = roomName.trim().slice(0, 50); // basic input limit

    if (!roomUsers.has(sanitized)) {
      roomUsers.set(sanitized, new Set());
    }

    const users = roomUsers.get(sanitized);

    if (users.size >= 2) {
      // Room is full — tell the client
      socket.emit("room-full", sanitized);
      return;
    }

    socket.join(sanitized);
    users.add(socket.id);
    socket.roomName = sanitized; // remember which room this socket is in

    console.log(`[join-room] ${socket.id} → "${sanitized}" (${users.size}/2)`);

    // Let the new user know they joined successfully
    socket.emit("room-joined", sanitized);

    // If a second user just joined, assign a single initiator.
    // The new socket creates the offer; the existing peer waits for it.
    if (users.size === 2) {
      socket.emit("ready", { initiator: true });
      socket.to(sanitized).emit("ready", { initiator: false });
    }
  });

  // ────────────────────────────────────────────────────────────
  //  OFFER  — Peer A's SDP offer is forwarded to the room
  // ────────────────────────────────────────────────────────────
  socket.on("offer", (data) => {
    // data = { offer, room }
    socket.to(data.room).emit("offer", data.offer);
  });

  // ────────────────────────────────────────────────────────────
  //  ANSWER — Peer B's SDP answer is forwarded to the room
  // ────────────────────────────────────────────────────────────
  socket.on("answer", (data) => {
    // data = { answer, room }
    socket.to(data.room).emit("answer", data.answer);
  });

  // ────────────────────────────────────────────────────────────
  //  ICE CANDIDATE — Relay ICE candidates between peers
  //  ICE (Interactive Connectivity Establishment) candidates
  //  describe possible network paths (host, server-reflexive,
  //  relay) the peer can be reached at.
  // ────────────────────────────────────────────────────────────
  socket.on("ice-candidate", (data) => {
    // data = { candidate, room }
    socket.to(data.room).emit("ice-candidate", data.candidate);
  });

  // ────────────────────────────────────────────────────────────
  //  DISCONNECT — Clean up room tracking
  // ────────────────────────────────────────────────────────────
  socket.on("disconnect", () => {
    console.log(`[disconnect] ${socket.id}`);
    const room = socket.roomName;
    if (room && roomUsers.has(room)) {
      roomUsers.get(room).delete(socket.id);
      if (roomUsers.get(room).size === 0) {
        roomUsers.delete(room);
      }
      // Notify the remaining peer that the other user left
      socket.to(room).emit("peer-disconnected");
    }
  });
});

// ── Start listening ──────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n  Signaling server running → http://localhost:${PORT}\n`);
});
