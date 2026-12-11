module.exports = {
  apps: [
    {
      name: "kanishka-net-v4",
      script: "./index.js",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "900M",
      restart_delay: 3000,
      env: {
        NODE_ENV: "production"
      }
    }
  ]
};