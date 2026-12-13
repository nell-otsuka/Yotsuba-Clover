import { RequestHandler, Response, Router } from 'express';
import { BazarrClient } from '../services/bazarrClient.js';
import { checkOpenSubtitlesLogin } from '../services/openSubtitlesLogin.js';
import {
  isValidBannerRotationSec,
  MAX_BANNER_ROTATION_SEC,
  MIN_BANNER_ROTATION_SEC,
  ServerSettingsStore,
} from '../store/serverSettingsStore.js';

type SubtitleAccounts = Pick<
  BazarrClient,
  'getOpenSubtitles' | 'saveOpenSubtitles' | 'removeOpenSubtitles'
>;

interface SettingsRoutesDeps {
  settings: ServerSettingsStore;
  bazarr: SubtitleAccounts;
  /** This server's OpenSubtitles.com app key, used to check an account before saving it. */
  openSubtitlesApiKey: string;
  /** Where the login check goes; only tests change it. */
  openSubtitlesApi?: string;
  requireAuth: RequestHandler;
  requireAdmin: RequestHandler;
}

const MAX_FIELD = 200;

function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_FIELD) : '';
}

export function createSettingsRoutes({
  settings,
  bazarr,
  openSubtitlesApiKey,
  openSubtitlesApi,
  requireAuth,
  requireAdmin,
}: SettingsRoutesDeps): Router {
  const router = Router();

  const sendOpenSubtitles = async (res: Response) => {
    const { username, loginFailed } = await bazarr.getOpenSubtitles();
    res.json({
      username,
      status: !username ? 'off' : loginFailed ? 'wrong' : 'on',
      checksLogin: Boolean(openSubtitlesApiKey),
    });
  };

  const failed = (res: Response, err: unknown) => {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Bazarr does not answer' });
  };

  router.get('/subtitles', requireAdmin, async (_req, res) => {
    try {
      await sendOpenSubtitles(res);
    } catch (err) {
      failed(res, err);
    }
  });

  router.put('/subtitles', requireAdmin, async (req, res) => {
    const body = (req.body ?? {}) as { username?: unknown; password?: unknown };
    const username = readText(body.username);
    const password = typeof body.password === 'string' ? body.password.slice(0, MAX_FIELD) : '';
    if (!username || !password) {
      res.status(400).json({ error: 'Enter the username and password' });
      return;
    }
    try {
      if (openSubtitlesApiKey) {
        const login = await checkOpenSubtitlesLogin(
          openSubtitlesApiKey,
          username,
          password,
          openSubtitlesApi
        );
        if (login === 'wrong') {
          res.status(400).json({ error: 'Wrong username or password' });
          return;
        }
      }
      await bazarr.saveOpenSubtitles(username, password);
      await sendOpenSubtitles(res);
    } catch (err) {
      failed(res, err);
    }
  });

  router.delete('/subtitles', requireAdmin, async (_req, res) => {
    try {
      await bazarr.removeOpenSubtitles();
      await sendOpenSubtitles(res);
    } catch (err) {
      failed(res, err);
    }
  });

  router.get('/general', requireAuth, (_req, res) => {
    res.json(settings.get());
  });

  router.put('/general', requireAdmin, (req, res) => {
    const { bannerRotationSec } = (req.body ?? {}) as { bannerRotationSec?: unknown };
    if (!isValidBannerRotationSec(bannerRotationSec)) {
      res.status(400).json({
        error: `Banner rotation must be 0 (off) or between ${MIN_BANNER_ROTATION_SEC} and ${MAX_BANNER_ROTATION_SEC} seconds`,
      });
      return;
    }
    res.json(settings.update({ bannerRotationSec }));
  });

  return router;
}
