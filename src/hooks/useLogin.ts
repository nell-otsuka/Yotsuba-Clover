import { useEffect, useState } from 'react';
import { authApi } from '../api/authApi';
import type { UserAccount } from '../types';
import { errorText } from '../utils/apiError';

/** Signing in, and before that where Jellyfin is on a new server. */
export function useLogin(onLogin: (username: string, password: string) => Promise<UserAccount>) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  /** Only on a new server that does not know where Jellyfin is. */
  const [needsJellyfin, setNeedsJellyfin] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [address, setAddress] = useState('');

  useEffect(() => {
    let active = true;
    authApi
      .getSetup()
      .then((setup) => {
        if (!active) return;
        setIsNew(setup.isNew);
        setNeedsJellyfin(setup.needsJellyfin);
        setAddress(setup.found);
      })
      .catch(() => {
        // Keep the sign-in form usable if the setup probe fails
      });
    return () => {
      active = false;
    };
  }, []);

  const submit = async (work: () => Promise<unknown>, fallback: string) => {
    setSubmitting(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      setSubmitting(false);
    }
  };

  const saveJellyfin = () =>
    submit(async () => {
      await authApi.setJellyfin(address);
      setNeedsJellyfin(false);
    }, 'Not saved');

  const signIn = async (username: string, password: string) => {
    if (!username.trim()) {
      setError('Enter your username');
      return;
    }
    await submit(() => onLogin(username.trim(), password), 'Wrong username or password');
  };

  return { submitting, error, needsJellyfin, isNew, address, setAddress, saveJellyfin, signIn };
}
