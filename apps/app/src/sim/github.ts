import { answered, bearer, ran, sentForm, type Part } from "./part.ts";

export interface SimGitHub {
  readonly onThisMac: string[];
  readonly people: Map<string, string>;
  readonly tokens: Map<string, string>;
  readonly pairings: Map<string, { polls: number; login: string }>;
  arriving: string[];
}

export function simGitHub(): SimGitHub {
  return {
    onThisMac: ["ada-lovelace", "ada-at-work"],
    people: new Map([["ada-lovelace", "Ada Lovelace"], ["ada-at-work", "Ada (Analytical Engines)"], ["grace-hopper", "Grace Hopper"]]),
    tokens: new Map([["sim-cli-ada-lovelace", "ada-lovelace"], ["sim-cli-ada-at-work", "ada-at-work"]]),
    pairings: new Map(),
    arriving: ["grace-hopper"],
  };
}

export function gitHubAccounts(github: SimGitHub): Part {
  return {
    run: (command) => {
      if (command.program !== "gh" || command.args[0] !== "auth") return undefined;
      if (command.args[1] === "status") return ran(JSON.stringify({ hosts: { "github.com": github.onThisMac.map((login) => ({ state: "success", login })) } }));
      if (command.args[1] === "token") {
        const login = command.args[command.args.indexOf("--user") + 1] ?? "";
        return github.onThisMac.includes(login) ? ran(`sim-cli-${login}\n`) : ran("", 1, "no oauth token found");
      }
      return undefined;
    },
    request: (ask) => {
      if (ask.url === "https://github.com/login/device/code") {
        const device = `device-${github.pairings.size + 1}`;
        github.pairings.set(device, { polls: 0, login: github.arriving[0] ?? "grace-hopper" });
        return answered({ device_code: device, user_code: "WDJB-MJHT", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5 });
      }
      if (ask.url === "https://github.com/login/oauth/access_token") {
        const pairing = github.pairings.get(sentForm(ask).get("device_code") ?? "");
        if (!pairing) return answered({ error: "expired_token" });
        pairing.polls += 1;
        if (pairing.polls < 2) return answered({ error: "authorization_pending" });
        const token = `sim-device-${pairing.login}`;
        github.tokens.set(token, pairing.login);
        return answered({ access_token: token, token_type: "bearer", scope: "repo,workflow,read:org" });
      }
      if (ask.url === "https://api.github.com/user") {
        const login = github.tokens.get(bearer(ask));
        return login ? answered({ login, name: github.people.get(login) ?? null }) : answered({ message: "Bad credentials" }, 401);
      }
      return undefined;
    },
  };
}
