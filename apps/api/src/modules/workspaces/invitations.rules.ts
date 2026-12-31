export const INVITATION_DAYS = 7;

export const invitationExpiry = () => new Date(Date.now() + INVITATION_DAYS * 24 * 60 * 60 * 1000);

export const isLive = (invitation: { expiresAt: Date }) => invitation.expiresAt > new Date();
