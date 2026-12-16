import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { loadEnv } from './env.js';
import { setupApp } from './setup-app.js';

async function bootstrap() {
  loadEnv();
  const app = await NestFactory.create(AppModule);
  // 컨테이너 PID 1 환경에서는 process.kill(pid, signal)이 EACCES로 실패하므로 정상 종료 시 process.exit(0)을 사용한다.
  app.enableShutdownHooks([], { useProcessExit: true });
  setupApp(app);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
