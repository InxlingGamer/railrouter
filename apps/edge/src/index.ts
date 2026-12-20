import { handle, LoginCoordinator, type CoordinatorStorage, type Deps, type Env } from "./relay.ts";

declare const caches: { default: { match(req: Request): Promise<Response | undefined>; put(req: Request, res: Response): Promise<void> } };

const deps = (): Deps => ({ fetch: (u, i) => fetch(u, i), cache: caches.default, now: () => Date.now() });

export default {
  fetch(req: Request, env: Env): Promise<Response> {
    return handle(req, env, deps());
  },
};

/** Durable Object: the single NJT login coordinator (binding `NJT_LOGIN`, see wrangler.toml). */
export class NjtLogin {
  private readonly coordinator: LoginCoordinator;
  constructor(state: { storage: CoordinatorStorage }, env: Env) {
    this.coordinator = new LoginCoordinator(state.storage, env, deps());
  }
  fetch(req: Request): Promise<Response> {
    return this.coordinator.fetch(req);
  }
}
