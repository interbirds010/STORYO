export default defineEventHandler((event) => {
  const host = getHeader(event, "host") || "";
  const remote = event.node.req.socket.remoteAddress || "";
  // Nuxt's dev fetch adapter omits socket metadata. The listener itself is bound
  // to 127.0.0.1; Host and same-origin mutation checks apply in both adapters.
  if (
    (remote &&
      !/^\[?::1\]?$|^127\.0\.0\.1$|^::ffff:127\.0\.0\.1$/.test(remote)) ||
    !["127.0.0.1:3107", "localhost:3107"].includes(host)
  )
    throw createError({ statusCode: 403, statusMessage: "Local access only" });
  if (!event.path.startsWith("/api/")) return;
  setHeader(event, "Cache-Control", "no-store");
  setHeader(event, "X-Content-Type-Options", "nosniff");
  const origin = getHeader(event, "origin");
  if (origin && origin !== `http://${host}`)
    throw createError({ statusCode: 403, statusMessage: "Origin rejected" });
  if (
    !["GET", "HEAD"].includes(event.method) &&
    (!origin || getHeader(event, "x-storyo-request") !== "1")
  )
    throw createError({
      statusCode: 403,
      statusMessage: "Local request header required",
    });
});
