export function validateTwin(twin) {
  const requireValue = (ok, message = "Invalid room geometry") => {
    if (!ok)
      throw Object.assign(new Error(message), { status: 400, public: true });
  };
  requireValue(
    Array.isArray(twin?.rooms) &&
      twin.rooms.length > 0 &&
      twin.rooms.length <= 80,
    "Provide 1–80 rooms.",
  );
  const rooms = [];
  for (const input of twin.rooms) {
    requireValue(
      typeof input?.name === "string" &&
        input.name.trim().length &&
        input.name.length <= 100,
      "Provide a room name.",
    );
    const { x, z, w, l, h, level } = input;
    for (const [value, min, max] of [
      [x, -2000, 2000],
      [z, -2000, 2000],
      [w, 1, 500],
      [l, 1, 500],
      [h, 1, 100],
    ])
      requireValue(Number.isFinite(value) && value >= min && value <= max);
    requireValue(Number.isInteger(level) && level >= -5 && level <= 100);
    const name = input.name.trim();
    for (const r of rooms) {
      requireValue(
        r.name.toLowerCase() !== name.toLowerCase(),
        "Name each room uniquely for matching findings.",
      );
      requireValue(
        r.level !== level ||
          Math.min(r.x + r.w, x + w) - Math.max(r.x, x) <= 1e-6 ||
          Math.min(r.z + r.l, z + l) - Math.max(r.z, z) <= 1e-6,
        "Rooms on the same floor cannot overlap.",
      );
    }
    rooms.push({
      name,
      x,
      z,
      w,
      l,
      h,
      level,
      measured: input.measured === true,
    });
  }
  return { rooms };
}
