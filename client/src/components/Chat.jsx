import { useState, useRef, useEffect } from "react";
import PropTypes from "prop-types";

/**
 *  Chat — Real-time messaging over RTCDataChannel.
 *  Messages are sent as JSON strings: { type: "chat", text: "..." }
 */
export default function Chat({ messages, onSend, disabled }) {
  const [text, setText] = useState("");
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text.trim());
    setText("");
  };

  return (
    <section className="panel">
      <h2>Chat</h2>
      <p className="hint">
        {disabled
          ? "Chat unlocks automatically when both users are connected."
          : "Messages you send here appear instantly for the other person."}
      </p>
      <div className="message-box">
        {messages.map((msg) => (
          <div key={msg.id} className={`msg ${msg.who}`}>
            <span className="label">{msg.who === "me" ? "You" : "Peer"}:</span>{" "}
            {msg.text}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <form className="chat-input-row" onSubmit={handleSubmit}>
        <input
          type="text"
          placeholder="Type a message…"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={disabled}
        />
        <button type="submit" disabled={disabled}>
          Send
        </button>
      </form>
    </section>
  );
}

Chat.propTypes = {
  messages: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      text: PropTypes.string.isRequired,
      who: PropTypes.oneOf(["me", "peer"]).isRequired,
    })
  ).isRequired,
  onSend: PropTypes.func.isRequired,
  disabled: PropTypes.bool.isRequired,
};
