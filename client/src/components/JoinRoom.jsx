import { useState } from "react";
import PropTypes from "prop-types";

/**
 *  JoinRoom — Lets the user enter a room name and join.
 *  Both peers must enter the same name to be paired.
 */
export default function JoinRoom({ onJoin }) {
  const [room, setRoom] = useState("");

  const handleSubmit = (e) => {
    e.preventDefault();
    if (room.trim()) onJoin(room.trim());
  };

  return (
    <section className="panel">
      <h2>Join a Room</h2>
      <p className="hint">Both users must enter the same room name to connect.</p>
      <form className="join-row" onSubmit={handleSubmit}>
        <input
          type="text"
          placeholder="Enter room name…"
          maxLength={50}
          autoComplete="off"
          value={room}
          onChange={(e) => setRoom(e.target.value)}
          autoFocus
        />
        <button type="submit">Join</button>
      </form>
    </section>
  );
}

JoinRoom.propTypes = {
  onJoin: PropTypes.func.isRequired,
};
