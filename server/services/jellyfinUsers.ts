import crypto from 'node:crypto';

import type { JellyfinUserDto } from '../types.js';
import { APP_VERSION } from '../version.js';
import { JellyfinError } from './jellyfinTypes.js';
import type { JellyfinAuthResult, JellyfinTransport } from './jellyfinTypes.js';

const CLIENT_HEADER = `MediaBrowser Client="Yotsuba Clover", Device="Web", Version="${APP_VERSION}"`;

function assertAccepted(res: Response): void {
  if (!res.ok) throw new Error('Jellyfin did not accept this');
}

export async function getPublicUsers(transport: JellyfinTransport): Promise<JellyfinUserDto[]> {
  try {
    const res = await transport.request(`${transport.baseUrl()}/Users/Public`, {
      headers: { Authorization: transport.authHeader() },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    return (await res.json()) as JellyfinUserDto[];
  } catch {
    return [];
  }
}

export async function authenticateByName(
  transport: JellyfinTransport,
  username: string,
  password: string
): Promise<JellyfinAuthResult> {
  const res = await transport.request(`${transport.baseUrl()}/Users/AuthenticateByName`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Jellyfin keeps one sign-in per device, so a shared id would sign out the user's other browsers
      Authorization: `${CLIENT_HEADER}, DeviceId="yotsuba-${crypto.randomUUID()}"`,
    },
    body: JSON.stringify({ Username: username, Pw: password }),
  });
  if (!res.ok) {
    const msg = res.status === 401 ? 'Wrong username or password' : 'Jellyfin does not answer';
    throw new JellyfinError(msg, res.status);
  }
  return (await res.json()) as JellyfinAuthResult;
}

export async function signOut(transport: JellyfinTransport, token: string): Promise<void> {
  await transport.request(`${transport.baseUrl()}/Sessions/Logout`, {
    method: 'POST',
    headers: { Authorization: transport.authHeader(token) },
  });
}

export async function getUser(
  transport: JellyfinTransport,
  userId: string,
  token: string
): Promise<JellyfinUserDto> {
  const res = await transport.request(`${transport.baseUrl()}/Users/${encodeURIComponent(userId)}`, {
    headers: { Authorization: transport.authHeader(token) },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new JellyfinError('Jellyfin did not accept this', res.status);
  return (await res.json()) as JellyfinUserDto;
}

export async function listUsers(
  transport: JellyfinTransport,
  adminToken: string
): Promise<JellyfinUserDto[]> {
  const res = await transport.request(`${transport.baseUrl()}/Users`, {
    headers: { Authorization: transport.authHeader(adminToken) },
  });
  assertAccepted(res);
  return (await res.json()) as JellyfinUserDto[];
}

/** Jellyfin replaces the whole policy on update, so existing fields are read and sent back. */
export async function updateUserPolicy(
  transport: JellyfinTransport,
  adminToken: string,
  userId: string,
  changes: NonNullable<JellyfinUserDto['Policy']>
): Promise<JellyfinUserDto> {
  const user = await getUser(transport, userId, adminToken);
  if (!user.Policy) throw new Error('Jellyfin did not accept this');
  const policy = { ...user.Policy, ...changes };
  const keys = Object.keys(changes) as (keyof typeof changes)[];
  if (keys.every((key) => Boolean(user.Policy?.[key]) === changes[key])) return user;

  const res = await transport.request(
    `${transport.baseUrl()}/Users/${encodeURIComponent(user.Id)}/Policy`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: transport.authHeader(adminToken),
      },
      body: JSON.stringify(policy),
    }
  );
  assertAccepted(res);
  return { ...user, Policy: policy };
}

export async function createUser(
  transport: JellyfinTransport,
  adminToken: string,
  name: string,
  password: string
): Promise<JellyfinUserDto> {
  const res = await transport.request(`${transport.baseUrl()}/Users/New`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: transport.authHeader(adminToken),
    },
    body: JSON.stringify({ Name: name, Password: password }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      /already exists/i.test(text)
        ? `There already is an account called ${name}`
        : 'Jellyfin did not accept this account'
    );
  }
  const created = (await res.json()) as JellyfinUserDto;
  try {
    return await updateUserPolicy(transport, adminToken, created.Id, { IsHidden: true });
  } catch (err) {
    // The account exists at this point, so creating it still counts as a success
    console.warn('[jellyfin] could not hide the new account from the login screen:', err);
    return created;
  }
}

export async function deleteUser(
  transport: JellyfinTransport,
  adminToken: string,
  userId: string
): Promise<void> {
  const res = await transport.request(`${transport.baseUrl()}/Users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: { Authorization: transport.authHeader(adminToken) },
  });
  assertAccepted(res);
}

export async function changePassword(
  transport: JellyfinTransport,
  userId: string,
  token: string,
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const res = await transport.request(
    `${transport.baseUrl()}/Users/Password?userId=${encodeURIComponent(userId)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: transport.authHeader(token),
      },
      body: JSON.stringify({
        CurrentPw: currentPassword,
        NewPw: newPassword,
      }),
    }
  );
  if (!res.ok) {
    const msg =
      res.status === 401 || res.status === 403
        ? 'Current password is incorrect'
        : 'Jellyfin did not accept this';
    throw new Error(msg);
  }
}

export async function resetPassword(
  transport: JellyfinTransport,
  adminToken: string,
  targetUserId: string,
  newPassword: string
): Promise<void> {
  const url = `${transport.baseUrl()}/Users/Password?userId=${encodeURIComponent(targetUserId)}`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: transport.authHeader(adminToken),
  };

  const resetRes = await transport.request(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ResetPassword: true }),
  });
  assertAccepted(resetRes);

  if (newPassword) {
    const setRes = await transport.request(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ CurrentPw: '', NewPw: newPassword }),
    });
    if (!setRes.ok) {
      throw new Error('The account has no password now. Set it again.');
    }
  }
}

export async function uploadAvatar(
  transport: JellyfinTransport,
  userId: string,
  token: string,
  base64Data: string,
  contentType: string
): Promise<void> {
  const res = await transport.request(
    `${transport.baseUrl()}/Users/${encodeURIComponent(userId)}/Images/Primary`,
    {
      method: 'POST',
      headers: {
        'Content-Type': contentType,
        Authorization: transport.authHeader(token),
      },
      body: base64Data,
    }
  );
  assertAccepted(res);
}

export async function deleteAvatar(
  transport: JellyfinTransport,
  userId: string,
  token: string
): Promise<void> {
  const res = await transport.request(
    `${transport.baseUrl()}/Users/${encodeURIComponent(userId)}/Images/Primary`,
    {
      method: 'DELETE',
      headers: { Authorization: transport.authHeader(token) },
    }
  );
  if (!res.ok && res.status !== 404) {
    throw new Error('Jellyfin did not accept this');
  }
}
