import { AccessToken } from 'livekit-server-sdk';
import fs from 'fs';
import path from 'path';

function loadRootEnv() {
  for (const file of [path.join(process.cwd(), '.env'), path.join(process.cwd(), '..', '.env')]) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

export default async function handler(req, res) {
  loadRootEnv();
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { roomName, identity, name, canPublish } = req.body || {};
  if (!roomName || !identity) return res.status(400).json({ error: 'roomName and identity required' });

  const apiKey = process.env.LIVEKIT_API_KEY || process.env.NEXT_PUBLIC_LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!apiKey || !apiSecret) return res.status(500).json({ error: 'LiveKit server credentials missing' });

  const at = new AccessToken(apiKey, apiSecret, {
    identity: String(identity),
    name: name || String(identity),
    ttl: '2h',
  });
  at.addGrant({
    room: String(roomName),
    roomJoin: true,
    canPublish: !!canPublish,
    canSubscribe: true,
    canPublishData: true,
  });

  return res.status(200).json({ token: await at.toJwt() });
}
