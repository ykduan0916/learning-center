import net from 'node:net';
if(process.env.NEXT_DIST_DIR && process.env.LEARNING_E2E !== '1'){
  throw Error('本项目不使用 NEXT_DIST_DIR。测试构建必须使用 LEARNING_E2E=1，已在写入构建产物前停止。');
}
if(process.env.LEARNING_E2E === '1'){
  console.log('构建目标：.next-test（隔离测试）');
} else {
  const occupied=await new Promise(resolve=>{
    const socket=net.connect({host:'127.0.0.1',port:3210});
    socket.setTimeout(1000);
    socket.once('connect',()=>{socket.destroy();resolve(true);});
    socket.once('error',()=>resolve(false));
    socket.once('timeout',()=>{socket.destroy();resolve(true);});
  });
  if(occupied)throw Error('3210 正式服务仍在运行，拒绝覆盖 .next。请使用 LEARNING_E2E=1 npm run build；正式发布先按验收流程停应用，不停数据库。');
  console.log('构建目标：.next（正式应用当前未运行）');
}
