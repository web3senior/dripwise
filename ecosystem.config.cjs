// PM2: `pm2 start ecosystem.config.cjs` on the VPS. The agent and the site run as two processes.
module.exports = {
  apps: [
    {
      name: 'dripwise-agent',
      script: 'agent/run.js',
      node_args: '--env-file=.env.local',
      restart_delay: 30000,
      max_restarts: 20,
    },
    {
      name: 'dripwise-web',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3020',
      env: { NODE_ENV: 'production' },
    },
  ],
}
