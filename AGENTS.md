# Agent-assisted installation

Use this guide when a user asks you to install **AdMob Workflows MCP**. Do the setup for them; ask only for what you cannot get safely.

## Keep credentials out of the conversation

- Ask for the **path** to the Google OAuth client file (`client_secret_*.json`), never its contents. Do not read or print it, the token file, or access tokens.
- The user signs in with Google in their own browser; never ask for a Google password or verification code.

## Steps

1. Check Node.js 24 or later (`node --version`) and the package: `npx -y admob-workflows-mcp@0.1.0 --help`.
2. If the user has no OAuth client yet, give them these steps (Google Cloud Console):
   1. Create or pick a project, then **APIs & Services > Library > AdMob API > Enable**.
   2. **OAuth consent screen**: External, add their Google account as a test user.
   3. **Credentials > Create credentials > OAuth client ID > Desktop app**, then download the JSON.
3. Look for `client_secret_*.json` in likely folders (Downloads) by file name only, and confirm the path.
4. Run the sign-in; it opens the browser and saves a refresh token in `~/.admob-mcp` with owner-only permissions:

   ```sh
   npx -y admob-workflows-mcp@0.1.0 auth-setup --client-file /absolute/path/client_secret.json
   ```

   Add `--readonly` if the user wants reports only. Add `--publisher pub-…` when they have several AdMob accounts.
5. Run `npx -y admob-workflows-mcp@0.1.0 doctor`.
6. Register the server in the user's client:

   ```sh
   claude mcp add --scope user admob -- npx -y admob-workflows-mcp@0.1.0 serve
   codex mcp add admob -- npx -y admob-workflows-mcp@0.1.0 serve
   ```

7. Install the skill: `npx -y admob-workflows-mcp@0.1.0 install-skill`.
8. Tell the user: the config path, which clients were registered, that creating apps and ad units works only if Google granted their account API create access (otherwise the tools return AdMob console steps), and that they should start a new session.

Do not create AdMob apps or ad units during installation.
