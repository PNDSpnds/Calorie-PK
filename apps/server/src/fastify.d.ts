import type { AppContext } from './context.js';
import type { AuthInfo } from './types.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** requireAuth 通过后挂载；未认证请求为 null。 */
    auth: AuthInfo | null;
  }
  interface FastifyInstance {
    /** 应用上下文（配置、DB、AI、限流器）；测试可通过 app.appContext 访问。 */
    appContext: AppContext;
  }
}

export {};
