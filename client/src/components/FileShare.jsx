import { useRef, useEffect } from "react";
import PropTypes from "prop-types";

/**
 *  ProgressBar — Shows percentage of chunks sent or received.
 */
function ProgressBar({ label, progress }) {
  if (!progress) return null;
  const pct = Math.round((progress.done / progress.total) * 100);
  return (
    <div className="progress-row">
      <span className="progress-label">{label}</span>
      <div className="progress-bar">
        <div className="progress-fill" style={{ width: `${pct}%` }} />
      </div>
      <span className="progress-text">{pct} %</span>
    </div>
  );
}

ProgressBar.propTypes = {
  label: PropTypes.string.isRequired,
  progress: PropTypes.shape({
    done: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
  }),
};

/**
 *  FileShare — Select a file, send it in 16 KB chunks over
 *  the DataChannel, and display incoming file download links.
 *
 *  CHUNKING LOGIC (recap):
 *    1. Read file → ArrayBuffer
 *    2. Send "file-meta" JSON (name, size, totalChunks)
 *    3. Send 16 KB ArrayBuffer slices
 *    4. Apply back-pressure (check bufferedAmount)
 *    5. Send "file-end" JSON
 *    6. Receiver reassembles Blob → download link
 */
export default function FileShare({
  fileLogs,
  onSendFile,
  disabled,
  sendProgress,
  recvProgress,
}) {
  const fileRef = useRef(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [fileLogs]);

  const handleSend = async () => {
    const file = fileRef.current?.files[0];
    if (!file) return;

    await onSendFile(file);

    if (fileRef.current) {
      fileRef.current.value = "";
    }
  };

  return (
    <section className="panel">
      <h2>File Sharing</h2>
      <p className="hint">
        {disabled
          ? "File sharing unlocks automatically when both users are connected."
          : "When you share a file, the other person gets a download entry here on their side."}
      </p>

      <div className="file-row">
        <input type="file" ref={fileRef} disabled={disabled} />
        <button onClick={handleSend} disabled={disabled}>
          Send File
        </button>
      </div>

      <ProgressBar label="Sending" progress={sendProgress} />
      <ProgressBar label="Receiving" progress={recvProgress} />

      <div className="log-box file-log">
        {fileLogs.map((entry) => (
          <div key={entry.id} className={`log-entry ${entry.type}`}>
            [{entry.time}] {entry.text}
            {entry.link && (
              <>
                {" — "}
                <a href={entry.link.url} download={entry.link.name}>
                  Download {entry.link.name}
                </a>
              </>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </section>
  );
}

FileShare.propTypes = {
  fileLogs: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      text: PropTypes.string.isRequired,
      type: PropTypes.string,
      link: PropTypes.shape({
        url: PropTypes.string.isRequired,
        name: PropTypes.string.isRequired,
      }),
      time: PropTypes.string.isRequired,
    })
  ).isRequired,
  onSendFile: PropTypes.func.isRequired,
  disabled: PropTypes.bool.isRequired,
  sendProgress: PropTypes.shape({
    done: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
  }),
  recvProgress: PropTypes.shape({
    done: PropTypes.number.isRequired,
    total: PropTypes.number.isRequired,
  }),
};
