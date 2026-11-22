import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {IMAGE_CASE, imageCaseUrl} from '../shared/demo-cases.mjs';
import {AppError} from './contracts.mjs';

// A versioned source asset, never a stored observation or answer.
const asset = new URL('../../assets/cases/site-worker.png', import.meta.url);
export function imageReference(id) {
  if(id!==IMAGE_CASE.id) throw new AppError('IMAGE_NOT_FOUND','未找到该图片案例。',404);
  return {id:IMAGE_CASE.id, version:IMAGE_CASE.version, name:IMAGE_CASE.imageName, mimeType:IMAGE_CASE.mimeType, url:imageCaseUrl(IMAGE_CASE)};
}
export async function readCaseImage(reference) {
  if(reference?.id!==IMAGE_CASE.id || reference.version!==IMAGE_CASE.version) throw new AppError('IMAGE_VERSION_UNAVAILABLE','原图片版本已不可用，请重新选择图片；不会替换为另一张图。',409);
  const bytes=await readFile(asset).catch(()=>{throw new AppError('IMAGE_UNAVAILABLE','案例图片暂不可用，请稍后重试。',503);});
  if(createHash('sha256').update(bytes).digest('hex')!==reference.version) throw new AppError('IMAGE_VERSION_UNAVAILABLE','图片内容与记录版本不符，已停止本次识别。',409);
  return bytes;
}
export async function inspectImage(provider, image, {question,runId,signal}) {
  const bytes=await readCaseImage(image);signal.throwIfAborted();
  const observed=await provider.inspect({image:{mimeType:image.mimeType,bytes},question,signal});
  signal.throwIfAborted();
  return {image,assessment:observed.observations.some(item=>item.certainty==='visible')?'observations_available':'inconclusive',summary:observed.summary,findings:observed.observations.map((item,index)=>({id:runId+':finding:'+index,...item,bbox:null})),uncertainties:observed.uncertainties,query:observed.query};
}
