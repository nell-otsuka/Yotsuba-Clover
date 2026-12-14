import { RequestHandler, Router } from 'express';
import { PartyBoard } from '../services/syncplay/partyBoard.js';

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
