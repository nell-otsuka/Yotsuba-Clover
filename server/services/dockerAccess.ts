const DOCKER_UNREACHABLE =
  /cannot connect to the docker daemon|failed to connect to the docker api|error during connect|permission denied while trying to connect|403 forbidden/i;

/** True when Docker itself is missing or refuses access, which says nothing about the container. */
export function isDockerUnreachable(err: unknown): boolean {
  const { code, message = '', stderr = '' } = (err ?? {}) as {
    code?: unknown;
    message?: string;
    stderr?: string;
  };
  return code === 'ENOENT' || DOCKER_UNREACHABLE.test(`${message}\n${stderr}`);
}
