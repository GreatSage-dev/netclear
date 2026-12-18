import { createApp } from '../src/server.mjs';

const { handleRequest } = createApp();

export default function handler(req, res) {
  return handleRequest(req, res);
}
