import type { RequestHandler } from "express";

/**
 * The React app of lesson 02 calls the API straight from the browser, from any origin. There is no
 * `Access-Control-Allow-Credentials`, so a cross-origin page can never use the session cookie.
 */
export const cors: RequestHandler = (req, res, next) => {
  res.set("Access-Control-Allow-Origin", "*");
  if (req.method === "OPTIONS" && req.get("access-control-request-method") !== undefined) {
    res.set({
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Max-Age": "86400",
    });
    res.status(204).end();
    return;
  }
  next();
};
