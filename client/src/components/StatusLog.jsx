import { useEffect, useRef } from "react";
import PropTypes from "prop-types";

/**
 *  StatusLog — Displays timestamped connection events.
 *  Shows ICE state, WebRTC connection state, DataChannel status, etc.
 */
export default function StatusLog({ logs }) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [logs]);

  return (
    <section className="panel">
      <h2>Connection Status</h2>
      <div className="log-box">
        {logs.map((entry) => (
          <div key={entry.id} className={`log-entry ${entry.type}`}>
            [{entry.time}] {entry.text}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </section>
  );
}

StatusLog.propTypes = {
  logs: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      text: PropTypes.string.isRequired,
      type: PropTypes.string,
      time: PropTypes.string.isRequired,
    })
  ).isRequired,
};
