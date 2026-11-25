export const BI_CHARTS=Object.freeze({trend:'月度趋势',ranking:'单位排名',severity:'违章等级'});
export const BI_ACTIONS=Object.freeze(['open','close','filter','chart','reset']);
export function biIntent(text,catalog,{open=false}={}){
 const s=String(text).replace(/[，,。！!？?\s]/g,'').replace(/ＢＩ|比爱|必爱/gi,'BI');
 if(!s||/不要|别打开|不打开|不能|如何|怎么打开|能否|是否|刚才|为什么/.test(s))return null;
 const board='(?:BI(?:看板)?|(?:违章(?:积分|记分)|安全监察|数据)?看板)';
 if(new RegExp('^(?:小安)?(?:请)?(?:帮我)?(?:打开|进入|展示|显示|调出)'+board+'(?:吧|一下|并分析.*|分析.*)?$','i').test(s))return {action:'open',analyze:/分析/.test(s)};
 if(open&&new RegExp('^(?:小安)?(?:请)?(?:帮我)?(?:退出|关闭|收起)'+board+'(?:吧|一下)?$','i').test(s))return {action:'close'};
 if(!open)return null;
 if(/^(?:请)?(?:重置|清空)(?:筛选|看板筛选)$/.test(s)||/^(?:显示|切换到|查看)?全部(?:单位|数据)$/.test(s))return {action:'reset'};
 const command=/^(?:请|帮我)?(?:切换(?:到|成|为)?|显示|查看|只看|筛选(?:到|为)?|选择)/;
 if(!command.test(s))return null;
 for(const [chart,label]of Object.entries(BI_CHARTS))if(s.endsWith(label)||s.endsWith(label+'图'))return {action:'chart',scope:{chart}};
 let target=s.replace(command,'').replace(/(?:的数据|数据|的情况|情况|吧|一下)$/,'');
 const monthText=target.match(/(1[0-2]|[1-9]|十一|十二|十|[一二三四五六七八九])月/);
 const cn={一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10,十一:11,十二:12};
 const month=monthText?(cn[monthText[1]]||Number(monthText[1])):undefined;
 if(monthText)target=target.replace(monthText[0],'').replace(/的$/,'');
 const matches=(catalog?.units||[]).filter(u=>[u.name,...(u.aliases||[])].includes(target));
 if((target===''&&month!==undefined)||matches.length===1)return {action:'filter',scope:{...(matches.length?{unitId:matches[0].id}:{}),...(month!==undefined?{month}:{})}};
 return {action:'unsupported',text:'没有执行筛选。请选择列表中的单位、已有月份，或说“显示月度趋势／单位排名／违章等级”。'};
}
