export type GoogleTokens = {
  address: string;
  accessToken: string;
  refreshToken: string;
};

export type GoogleAuth = {
  createAuthorizationUrl: (state: string, redirectUri: string) => string;
  exchangeCode: (code: string, redirectUri: string) => Promise<GoogleTokens>;
};

const gmailReadonly = "https://www.googleapis.com/auth/gmail.readonly";

export function googleAuthFromEnv(): GoogleAuth {
  const clientId = process.env.GOOGLE_CLIENT_ID ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";

  return {
    createAuthorizationUrl(state, redirectUri) {
      const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("response_type", "code");
      url.searchParams.set("scope", gmailReadonly);
      url.searchParams.set("access_type", "offline");
      url.searchParams.set("prompt", "consent");
      url.searchParams.set("state", state);
      return url.toString();
    },
    async exchangeCode(code, redirectUri) {
      if (!clientId || !clientSecret) {
        throw new Error("Google OAuth client is not configured");
      }

      const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      if (!tokenResponse.ok) {
        throw new Error("Google sign-in failed");
      }

      const tokens = (await tokenResponse.json()) as {
        access_token?: string;
        refresh_token?: string;
      };
      if (!tokens.access_token || !tokens.refresh_token) {
        throw new Error("Google sign-in did not return tokens");
      }

      const profileResponse = await fetch(
        "https://gmail.googleapis.com/gmail/v1/users/me/profile",
        { headers: { authorization: `Bearer ${tokens.access_token}` } },
      );
      if (!profileResponse.ok) {
        throw new Error(
          await gmailProfileFailure(tokens.access_token, profileResponse),
        );
      }
      const profile = (await profileResponse.json()) as { emailAddress?: string };
      if (!profile.emailAddress) {
        throw new Error("Could not read the Gmail Mailbox address");
      }

      return {
        address: profile.emailAddress,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
      };
    },
  };
}

async function gmailProfileFailure(
  accessToken: string,
  profileResponse: Response,
): Promise<string> {
  const body = await profileResponse.text();
  let detail = body;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    detail = parsed.error?.message ?? body;
  } catch {
    // Keep the raw body when Google does not return JSON.
  }
  const scopes = await grantedScopes(accessToken);
  const message = `Could not read the Gmail Mailbox address (${profileResponse.status}: ${detail}; scopes: ${scopes || "unknown"})`;
  console.error(message);
  return message;
}

async function grantedScopes(accessToken: string): Promise<string> {
  const response = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
  );
  if (!response.ok) {
    return "";
  }
  const info = (await response.json()) as { scope?: string };
  return info.scope ?? "";
}
