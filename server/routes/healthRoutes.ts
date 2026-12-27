import { type RequestHandler, Router } from 'express';
import { type JellyfinClient } from '../services/jellyfinClient.js';
import { type PartyBoard } from '../services/syncplay/partyBoard.js';

export function createHealthRoutes(jellyfin: JellyfinClient): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const jellyfinOk = await jellyfin.ping();
    res.json({
      ok: true,
      jellyfin: jellyfinOk ? 'connected' : 'unreachable',
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}

interface WatchPartyRoutesDeps {
  board: PartyBoard;
  requireAuth: RequestHandler;
}

export function createWatchPartyRoutes({ board, requireAuth }: WatchPartyRoutesDeps): Router {
  const router = Router();

  router.get('/', requireAuth, (_req, res) => {
    res.json({ parties: board.list() });
  });

  return router;
}
