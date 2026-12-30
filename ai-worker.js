import {pipeline,env} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.3.3/dist/transformers.min.js';
env.allowLocalModels=false;
const cache={};
async function getPipe(task,model,progress){
 const key=task+'/'+model;if(cache[key])return cache[key];
 const device=navigator.gpu?'webgpu':'wasm';
 progress({type:'status',msg:'Model load: '+model+' ('+device+')'});
 try{cache[key]=await pipeline(task,model,{device,dtype:device==='webgpu'?'q4':'q8',progress_callback:p=>{
   if(p.status==='progress')progress({type:'download',file:p.file,percent:Math.round(p.progress||0)})}})}
 catch(e){if(device!=='wasm'){progress({type:'status',msg:'WebGPU fail, WASM fallback'});
   cache[key]=await pipeline(task,model,{device:'wasm',dtype:'q8'})}else throw e}
 return cache[key]}
self.onmessage=async e=>{
 const{id,kind,prompt}=e.data,t0=performance.now();
 const progress=d=>self.postMessage({id,...d});
 try{
  let out;
  if(kind==='compute'){let s=0;for(let i=0;i<5e7;i++)s+=Math.sqrt(i);
   out='JS compute done, sum='+s.toFixed(2)}
  else if(kind==='summary'){const p=await getPipe('summarization','Xenova/distilbart-cnn-6-6',progress);
   out=(await p(prompt,{max_new_tokens:80}))[0].summary_text}
  else{const model=kind==='qwen'?'onnx-community/Qwen2.5-0.5B-Instruct':'HuggingFaceTB/SmolLM2-360M-Instruct';
   const p=await getPipe('text-generation',model,progress);
   const r=await p([{role:'user',content:prompt}],{max_new_tokens:128,do_sample:false});
   out=r[0].generated_text.at(-1)?.content||JSON.stringify(r[0].generated_text)}
  progress({type:'result',result:out,ms:Math.round(performance.now()-t0)});
 }catch(err){progress({type:'error',error:String(err?.message||err),ms:Math.round(performance.now()-t0)})}
};
