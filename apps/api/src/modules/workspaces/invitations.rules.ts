export const INVITATION_DAYS = 7;

export const invitationExpiry = (now: Date) =>
  new Date(now.getTime() + INVITATION_DAYS * 24 * 60 * 60 * 1000);

export const isLive = (invitation: { expiresAt: Date }, now: Date) => invitation.expiresAt > now;
