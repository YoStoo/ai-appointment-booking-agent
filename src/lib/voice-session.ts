export type VoiceJoinResult = { ok: false; reason: string };
export type VoiceSessionHandle = { callId: string };

export function activeVoiceCall(callId: string): VoiceSessionHandle | null {
  void callId;
  return null;
}

export async function joinVoiceCall(options: { callId: string; phone: string }): Promise<VoiceJoinResult> {
  void options;
  return { ok: false, reason: "portfolio_simulator" };
}

export function releaseVoiceCall(callId: string): void {
  void callId;
}

export function releaseVoiceCallsForPhone(phone: string): void {
  void phone;
}

export function goodbyeAudioDurationMs(): number {
  return 0;
}
