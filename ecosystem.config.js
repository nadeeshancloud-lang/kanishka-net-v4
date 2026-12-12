const fs=require('node:fs'),path=require('node:path');
const runtime=path.join(__dirname,'.runtime','node','bin','node');
module.exports={apps:[{
  name:'kanishka-net-v4',cwd:__dirname,script:'./index.js',
  ...(fs.existsSync(runtime)?{interpreter:runtime}:{}),
  instances:1,autorestart:true,watch:false,stop_exit_codes:[0],
  restart_delay:3000,max_memory_restart:'500M',env:{NODE_ENV:'production'}
}]};
