import Redis from "ioredis";

// Redis supplies the clock and serializes the whole check across processes.
// A distinct member per request keeps simultaneous submissions separate.
const reserve = `
  local time = redis.call('TIME')
  local now = time[1] * 1000 + math.floor(time[2] / 1000)
  local key = KEYS[1]
  redis.call('ZREMRANGEBYSCORE', key, '-inf', now - 10000)
  if redis.call('ZCARD', key) >= 5 then
    local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
    return tonumber(oldest[2]) + 10000 - now
  end
  redis.call('ZADD', key, now, ARGV[1])
  redis.call('PEXPIRE', key, 10000)
  return 0
`;

export function createChatLimiter(url: string) {
  let client: Redis | undefined;
  return {
    async attempt(userId: string) {
      if (!client || client.status === "end") {
        client = new Redis(url, {
          connectTimeout: 2000, commandTimeout: 2500, retryStrategy: () => null,
          autoResendUnfulfilledCommands: false, enableReadyCheck: false,
        });
        // The request handles command errors. Do not log connection details.
        client.on("error", () => {});
      }
      const delay = await client.eval(reserve, 1, "krikbuzz:chat:" + userId, crypto.randomUUID());
      if (typeof delay !== "number" || !Number.isSafeInteger(delay) || delay < 0) {
        throw new Error("Chat limit unavailable");
      }
      return delay;
    },
    close() { client?.disconnect(); },
  };
}
