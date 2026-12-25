import { serve } from "@hono/node-server";
import { Hono } from "hono";

const app = new Hono();
serve({ fetch: app.fetch, port: Number(process.env.API_PORT ?? 4300), hostname: "127.0.0.1" });
