import type { CastMemberDto } from '../types.js';

export interface CastCredit extends CastMemberDto {
  /** The person's id at the source, when it has one. */
  personId?: string | number | null;
}

const CAST_LIMIT = 12;

/**
 * Lists each person once, in credit order. A person credited for several
 * roles keeps all of them, joined, and the first photo found.
 */
export function mergeCast(credits: CastCredit[], limit = CAST_LIMIT): CastMemberDto[] {
  const people = new Map<string, { member: CastMemberDto; roles: string[] }>();
  for (const { personId, name, character, profile } of credits) {
    const key =
      personId != null && personId !== '' ? `id:${personId}` : `name:${name.trim().toLowerCase()}`;
    const known = people.get(key);
    const role = character.trim();
    if (!known) {
      if (people.size >= limit) continue;
      people.set(key, { member: { name, character: role, profile }, roles: role ? [role] : [] });
      continue;
    }
    if (role && !known.roles.some((r) => r.toLowerCase() === role.toLowerCase())) {
      known.roles.push(role);
    }
    known.member.profile ??= profile;
  }
  return [...people.values()].map(({ member, roles }) => ({
    ...member,
    character: roles.join(', '),
  }));
}
