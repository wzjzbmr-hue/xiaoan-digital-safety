export const workPlanModules=[['src/shared/business-date.mjs','北京时间日期边界；新轮受理冻结，原轮重试复用'],['src/server/work-plan.mjs','私有预解析案例、按日期覆盖全量筛选、完整统计、行/单元格证据投影；不调用模型']].map(([file,responsibility])=>({file,responsibility}));
export const workPlanRoutes=[{method:'POST',path:'/api/conversations/:id/document-case',input:'{id:weekly-work-plan}',output:'{resource,conversation,case:{id,asOf}}；不返回原始JSON或个人列',boundary:'现有owner会话；重复同版本复用资料；配置缺失503、非法ID404、归属不匹配404；不生成回答、不启动人物'}];
export const workPlanModels={
 'S1-WP01':{title:'周管控案例与资料持续上下文',source:`flowchart LR
 XLSX[用户工作簿] --> Build[离线日期平移及字段提取]
 Build --> Private[私有计划JSON]
 Private --> Attach[归属校验及版本去重]
 Attach --> Resource[当前会话资料快照]
 Resource --> Scope[按日期覆盖全部记录筛选]
 Scope --> Facts[完整计数与原表行定位]
 Facts --> Normal[正常检索及当前轮生成]
 Normal --> Read[表格摘录及程序统计溯源]
 Resource --> Follow[后续问题或刷新恢复]
 Follow --> Scope`},
 'S1-WP02':{title:'周计划冷启动和后续提问活动',source:`flowchart TD
 Start[点击文档案例] --> Busy{当前回答进行中}
 Busy -->|是| Wait[提示先等待或停止 不自动取消]
 Busy -->|否| Load[沿用当前会话并载入资料]
 Load --> Ready{归属及资料版本有效}
 Ready -->|否| Error[显示失败且不发送裸问题]
 Ready -->|是| Ask[提交启动问题]
 Ask --> Date[冻结北京时间业务日]
 Date --> Filter[解析今天明天或显式日期并筛选跨日任务]
 Filter --> Count[计算完整记录数和地点文字去重数]
 Count --> Answer[同轮生成有依据的风险建议]
 Answer --> Anchors[按实际引用定位表格字段和统计]
 Anchors --> Evidence[点击表格依据或原文]
 Answer --> Follow[继续同一会话提问]
 Follow --> Date
 Error --> Retry[重新载入或添加其他资料]
 Retry --> Load`}
};
export const workPlanDictionary={businessDate:'Manifest新增YYYY-MM-DD北京时间业务日，无新SQL列；普通新轮使用当前受理日，原轮retry复用原值；幂等不重复受理；history.businessDate优先由对应run的受理业务日投影，旧数据才按消息created_at回退，无日期的后续问题按原消息日期解析相对词，避免午夜漂移',caseData:'xiaoan-work-plan/v1；私有JSON含asOf/originalAsOf/dateShiftDays/records；前处理不预置回答，不自动按运行日伪造计划',record:'id/sheet/row/site/content/time/startDate/endDate/risk/controls/cells，unit/type/name用于本地筛选且不投影云端证据；原表人员列不进入模型证据。只发送已获授权的作业地点、内容、时间、风险等级、措施及必要溯源位置',scope:'startDate<=查询结束 && endDate>=查询开始，包含隐藏行；记录总数与地点文字去重数分开，不能称地点文字去重等于实际物理现场数',source:'origin=upload；location.kind=work-plan；projection=summary或row；统计来源与原表摘录明确区分，包含工作表/行/单元格，不伪称法条；structured_plan_projection由程序匹配已引用统计/字段，不认证专业结论；普通RAG缺引文不被提权',retrieval:'总览完整统计及全部匹配地点；优先二级/三级标签的详情仅为选取证据，不把作业风险当违章等级。混合其他文档时保留其他资料检索槽位',limits:'仅指定XLSX经离线预处理，不宣称任意XLSX上传解析已实现；外部真实验证必须有业务字段外发授权'};
