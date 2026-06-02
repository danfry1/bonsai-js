// Runs the API server and the Vite dev server together.
export {}

const server = Bun.spawn(['bun', 'run', '--watch', 'server/index.ts'], {
  stdio: ['inherit', 'inherit', 'inherit'],
})
const web = Bun.spawn(['bunx', 'vite'], {
  stdio: ['inherit', 'inherit', 'inherit'],
})

function shutdown() {
  server.kill()
  web.kill()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

await Promise.race([server.exited, web.exited])
shutdown()
