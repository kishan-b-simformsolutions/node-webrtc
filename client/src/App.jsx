import { useState } from "react";
import useWebRTC from "./hooks/useWebRTC";
import JoinRoom from "./components/JoinRoom";
import StatusLog from "./components/StatusLog";
import Chat from "./components/Chat";
import FileShare from "./components/FileShare";
import "./App.css";

/**
 *  App — Root component.
 *  Composes the four panels: JoinRoom, StatusLog, Chat, FileShare.
 *  All WebRTC + signaling state lives in the useWebRTC hook.
 */
export default function App() {
  const [activeTab, setActiveTab] = useState("chat");
  const {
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
  } = useWebRTC();

  let sharingStatusLabel = "Not Ready";
  if (channelOpen) {
    sharingStatusLabel = "Both Connected";
  } else if (peerJoined) {
    sharingStatusLabel = "Opening Channel";
  } else if (joined) {
    sharingStatusLabel = "Waiting For Peer";
  }

  return (
    <>
      <header>
        <h1>WebRTC DataChannel Demo</h1>
        <p className="subtitle">
          Peer-to-peer chat &amp; file sharing 
        </p>
        {joined && (
          <span className="room-badge">
            Room: <strong>{roomName}</strong>{" "}
            <span className={`state-dot ${connectionState}`} />
          </span>
        )}
      </header>

      <main>
        {!joined && <JoinRoom onJoin={joinRoom} />}

        {joined && (
          <section className={`panel share-status ${channelOpen ? "active" : "waiting"}`}>
            <div className="share-status-top">
              <h2>Sharing Status</h2>
              <span className={`share-status-badge ${channelOpen ? "active" : "waiting"}`}>
                {sharingStatusLabel}
              </span>
            </div>
          </section>
        )}

        {joined && <StatusLog logs={logs} />}

        {joined && (
          <section className="share-tabs-panel">
            <div className="share-tabs" role="tablist" aria-label="Sharing tools">
              <button
                type="button"
                role="tab"
                className={`share-tab ${activeTab === "chat" ? "active" : ""}`}
                aria-selected={activeTab === "chat"}
                onClick={() => setActiveTab("chat")}
              >
                Chat
              </button>
              <button
                type="button"
                role="tab"
                className={`share-tab ${activeTab === "files" ? "active" : ""}`}
                aria-selected={activeTab === "files"}
                onClick={() => setActiveTab("files")}
              >
                File Sharing
              </button>
            </div>
          </section>
        )}

        {joined && activeTab === "chat" && (
          <Chat
            messages={messages}
            onSend={sendMessage}
            disabled={!channelOpen}
          />
        )}

        {joined && activeTab === "files" && (
          <FileShare
            fileLogs={fileLogs}
            onSendFile={sendFile}
            disabled={!channelOpen}
            sendProgress={sendProgress}
            recvProgress={recvProgress}
          />
        )}
      </main>
    </>
  );
}
