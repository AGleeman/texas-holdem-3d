import React, { useEffect, useMemo, useState } from 'react';
import type { BossKeyMode } from '../engine/types.js';

interface ReportTemplate {
  docTitle: string;
  sheetName: string;
  updatedAt: string;
  kpis: Array<{ label: string; value: string; delta: string; up: boolean }>;
  columns: string[];
  rows: Array<string[]>;
}

interface CopyTemplate {
  docTitle: string;
  subtitle: string;
  owner: string;
  sections: Array<{ heading: string; body: string }>;
  actions: Array<{ task: string; owner: string; due: string; status: string }>;
}

interface SpcCaseTemplate {
  docTitle: string;
  refTag: string;
  courtLevel: string;
  category: string;
  issue: string;
  ruleSummary: string;
  factsOutline: string[];
  keyTakeaways: string[];
}

const REPORT_TEMPLATES: readonly ReportTemplate[] = [
  {
    docTitle: '2026年Q4华东区域营收与回款明细表 - 表格',
    sheetName: '区域汇总_Q4',
    updatedAt: '最后保存：今天 10:32',
    kpis: [
      { label: '季度营业收入', value: '¥ 12,840,500', delta: '+14.2%', up: true },
      { label: '实际回款率', value: '91.6%', delta: '+3.1pp', up: true },
      { label: '逾期应收余额', value: '¥ 684,200', delta: '-8.4%', up: true },
      { label: '综合毛利率', value: '36.8%', delta: '-0.6pp', up: false },
    ],
    columns: ['大区 / 城市', '预算目标(万)', '实际完成(万)', '达成率', '回款金额(万)', '逾期笔数', '状态'],
    rows: [
      ['上海核心区', '420.0', '468.5', '111.5%', '442.1', '1', '正常'],
      ['杭州及浙北', '260.0', '271.2', '104.3%', '248.0', '2', '正常'],
      ['南京及苏南', '240.0', '229.8', '95.8%', '205.6', '3', '跟进中'],
      ['苏州工业园', '185.0', '202.4', '109.4%', '188.9', '0', '正常'],
      ['宁波港区组', '115.0', '112.1', '97.5%', '91.5', '2', '待对账'],
      ['合计 / 均值', '1,220.0', '1,284.0', '105.2%', '1,176.1', '8', '复核通过'],
    ],
  },
  {
    docTitle: '年度运营成本与预算执行对比表 - 表格',
    sheetName: '费用核算_V3',
    updatedAt: '最后保存：今天 09:58',
    kpis: [
      { label: '年度总预算', value: '¥ 8,600,000', delta: '基准', up: true },
      { label: '累计已支出', value: '¥ 7,912,300', delta: '92.0%', up: true },
      { label: '同比节约额', value: '¥ 318,400', delta: '-3.9%', up: true },
      { label: '待核销报销', value: '¥ 94,600', delta: '12 笔', up: false },
    ],
    columns: ['科目代码', '费用项目', '年度预算(万)', '实际发生(万)', '偏差率', '归口部门', '备注'],
    rows: [
      ['5101-01', '云资源与带宽', '165.0', '152.4', '-7.6%', '技术运维部', '已切换包年实例'],
      ['5102-04', '差旅与外勤津贴', '98.0', '91.8', '-6.3%', '综合管理部', '含 Q4 审计出差'],
      ['5201-02', '渠道投放费用', '310.0', '298.5', '-3.7%', '市场增长部', '按 ROI 动态调优'],
      ['5203-01', '法务与合规咨询', '85.0', '82.2', '-3.3%', '法务合规部', '常规年度顾问'],
      ['5301-06', '办公与物业支出', '202.0', '166.3', '-17.7%', '行政部', '续签租金折让'],
      ['合计', '全口径运营成本', '860.0', '791.2', '-8.0%', '财务中心', '待年终结账'],
    ],
  },
  {
    docTitle: '供应链履约时效与库存周转分析 - 表格',
    sheetName: '仓储周转_周报',
    updatedAt: '最后保存：昨天 18:15',
    kpis: [
      { label: '准时交付率', value: '97.4%', delta: '+1.8pp', up: true },
      { label: '平均周转天数', value: '24.5 天', delta: '-2.1 天', up: true },
      { label: '异常滞留件', value: '19 单', delta: '-6 单', up: true },
      { label: '安全库存达标', value: '94.2%', delta: '+0.9pp', up: true },
    ],
    columns: ['仓点编号', '所属区域', '日均出库单量', '准时率', '周转天数', '异常件', '负责人'],
    rows: [
      ['WH-SH01', '嘉定中心仓', '1,842', '98.2%', '21.0', '3', '周明'],
      ['WH-KS02', '昆山备货仓', '1,126', '97.6%', '23.4', '4', '陈静'],
      ['WH-HZ03', '萧山分拨仓', '964', '96.9%', '25.8', '5', '王宇'],
      ['WH-NB04', '北仑前置仓', '612', '95.8%', '29.2', '6', '林涛'],
      ['WH-GZ05', '番禺南区仓', '1,305', '98.0%', '23.1', '1', '赵楠'],
    ],
  },
];

const COPY_TEMPLATES: readonly CopyTemplate[] = [
  {
    docTitle: 'Q4 客户留存与续约增长复盘方案 - 文档',
    subtitle: '内部讨论稿 · 版本 V2.4 · 客户成功与商务中心',
    owner: '整理：项目推进组',
    sections: [
      {
        heading: '一、阶段背景与核心问题',
        body: '围绕第四季度续约窗口，存量重点客户续约率整体保持稳定，但中型客户在合同到期前 45 天内的沟通频次偏低，部分需求未能及时闭环，导致报价拉锯周期有所拉长。',
      },
      {
        heading: '二、关键改善措施',
        body: '建立到期前 60/30/15 天三级预警看板，将使用率数据、历史工单满意度与续约方案绑定同步推送；针对高频反馈的功能与服务响应节点，提前输出定制化优化清单，缩短跨部门审批路径。',
      },
      {
        heading: '三、下阶段资源协同建议',
        body: '请交付、技术与法务条线在每周三例会对齐重点项目风险，对标准条款以外的补充协议预先沉淀审批模板，确保常规续约单在 3 个工作日内完成评审闭环。',
      },
    ],
    actions: [
      { task: '梳理 Q1 待续约客户分层清单', owner: '客户成功部', due: '本周五', status: '进行中' },
      { task: '更新标准合同及补充协议模版', owner: '法务合规部', due: '下周二', status: '待评审' },
      { task: '上线到期预警自动邮件提醒', owner: '信息系统部', due: '下周五', status: '排期中' },
    ],
  },
  {
    docTitle: '跨部门项目协同流程提效备忘录 - 文档',
    subtitle: '工作流规范草案 · 供管理例会审阅',
    owner: '拟稿：运营支持组',
    sections: [
      {
        heading: '一、流程卡点盘点',
        body: '抽样统计近三个月的跨部门协作任务，平均等待确认时长占总周期的 42%。主要原因在于需求输入口径不统一、并行审批缺乏明确主责人，以及变更信息未同步至同一文档台账。',
      },
      {
        heading: '二、标准化协作机制',
        body: '推行「一页式立项卡片」，在发起环节明确业务目标、交付标准、截止日期与唯一接口人；对于影响范围可控的常规事项启用默认限时确认机制，避免因信息滞留影响整体排期。',
      },
      {
        heading: '三、预期收益评估',
        body: '试点运行两个月后，预计需求流转返工率可下降 25% 以上，重点项目的周报汇总耗时缩短一半，各条线可更直观地追踪阻塞节点与里程碑达成情况。',
      },
    ],
    actions: [
      { task: '发布一页式立项模板', owner: '运营支持组', due: '本周四', status: '已完成' },
      { task: '开展试点部门操作培训', owner: '人力资源部', due: '下周一', status: '待通知' },
      { task: '输出首月流程效能复盘', owner: 'PMO', due: '月底', status: '未开始' },
    ],
  },
  {
    docTitle: '年度品牌传播与内容运营策划案 - 文档',
    subtitle: '执行简报 · 市场传播部',
    owner: '编制：内容策划组',
    sections: [
      {
        heading: '一、传播主线定位',
        body: '紧扣「专业、克制、可验证」的内容调性，减少同质化口号式推广，重点围绕真实客户案例拆解、行业实操方法论与一线团队访谈，沉淀长期可检索的优质内容资产。',
      },
      {
        heading: '二、渠道节奏安排',
        body: '采取「深度长文打底 + 短摘要分发 + 闭门沙龙转化」的三层结构。每周保持 1 篇高质量主题稿件输出，配套要点卡片供销售与顾问团队在客户沟通场景中按需引用。',
      },
      {
        heading: '三、效果监测指标',
        body: '重点考核有效阅读完成率、线索转有效商机比例以及内容在重点客户跟进中的二次分享次数，按月复盘选题结构并动态调整排期。',
      },
    ],
    actions: [
      { task: '确定一季度 12 期选题池', owner: '内容策划组', due: '本周三', status: '审核中' },
      { task: '对接客户案例授权访谈', owner: '商务拓展组', due: '下周三', status: '进行中' },
      { task: '搭建月度数据归因看板', owner: '市场增长组', due: '下周末', status: '排期中' },
    ],
  },
];

const SPC_CASE_TEMPLATES: readonly SpcCaseTemplate[] = [
  {
    docTitle: '最高法参考裁判规则研读：违约金酌减与举证责任 - 法律文库',
    refTag: '民商事裁判规则摘要（研习资料）',
    courtLevel: '最高人民法院民商事审判实务要点',
    category: '合同纠纷 · 违约责任',
    issue: '当事人在合同中约定较高违约金后主张调整的，举证责任如何分配？法院考量“实际损失”及“预期利益”的审查维度有哪些？',
    ruleSummary: '当事人主张约定的违约金过高请求予以适当减少的，应承担举证责任；守约方仍需就违约造成的实际损失及合同履行后可以获得的利益提交初步证据。人民法院应以实际损失为基础，兼顾合同的履行情况、当事人的过错程度以及预期利益等综合因素，根据公平原则和诚信原则予以衡量。',
    factsOutline: [
      '双方签订长期商业合作协议，明确约定若一方擅自解约，须按合同总价一定比例支付违约金。',
      '履行过程中，违约方以市场环境变化及约定比例过重为由提前终止履行，守约方诉请全额支付违约金。',
      '审理重点聚焦于：违约方是否就“过分高于损失”完成初步证明，以及守约方在合理替代交易中是否履行减损义务。',
    ],
    keyTakeaways: [
      '起草合同时应结合行业毛利率与替代成本合理设定违约金区间，并保留履约成本与商机损失凭证。',
      '诉讼抗辩主张酌减的，应同步围绕“减损义务”和“合同未履行部分过错比例”提交类比数据。',
      '实务研习提示：本页为抽象裁判规则要点摘编，正式引用具体案号前须通过权威法规案例库核对全文。',
    ],
  },
  {
    docTitle: '最高法参考裁判规则研读：非破产情形股东出资加速到期 - 法律文库',
    refTag: '公司法实务要点汇编（研习资料）',
    courtLevel: '最高人民法院公司商事审判口径',
    category: '公司纠纷 · 股东责任',
    issue: '公司不能清偿到期债务时，债权人要求未届出资期限的股东在未出资范围内承担责任，应当如何审查？',
    ruleSummary: '结合现行公司法相关规定与司法实务口径，公司不能清偿到期债务的，公司或者已到期债权的债权人有权要求已认缴出资但未届出资期限的股东提前缴纳出资。审查时应关注债务是否合法有效并已届清偿期、公司是否确无可供执行财产或存在恶化偿债能力的情形。',
    factsOutline: [
      '某有限责任公司注册资本采用认缴制，章程约定较长出资期限；经营期间对外形成大额已到期应付货款。',
      '债权人取得生效债权确认文书后申请执行，经查询公司名下无足额可供执行财产，遂请求股东提前履行出资义务。',
      '争议焦点集中在加速到期的法定触发条件、股东抗辩范围以及“入库规则”下的清偿顺位安排。',
    ],
    keyTakeaways: [
      '投资人在认缴出资时应审慎评估经营周期与负债规模，避免盲目设置畸高认缴金额。',
      '债权人主张加速到期前，应完善催告、债权确认及公司资不抵债/无财产可供执行的初步证据链。',
      '实务研习提示：本页为抽象裁判规则要点摘编，正式出具意见前须核查现行法条及最新指导性/参考案例原文。',
    ],
  },
  {
    docTitle: '最高法参考裁判规则研读：建设工程施工合同无效后的折价补偿 - 法律文库',
    refTag: '建工审判实务要点（研习资料）',
    courtLevel: '最高人民法院建设工程争议要点',
    category: '建设工程 · 工程价款',
    issue: '建设工程施工合同被认定无效，但工程经竣工验收合格的，折价补偿标准应当如何参照适用？',
    ruleSummary: '建设工程施工合同无效，但是建设工程经验收合格的，可以参照合同关于工程价款的约定折价补偿承包人；验收不合格经修复后合格的，发包人可以请求承包人承担修复费用。同时，发包人与承包人双方对合同无效存在过错的，应按过错比例就停工、窝工等损失作出均衡分担。',
    factsOutline: [
      '涉案项目因招投标程序瑕疵或资质借用导致施工合同无效，但主体结构及分项工程最终通过竣工验收。',
      '结算阶段双方就工程量签证、变更计价口径及质保金返还条件产生较大分歧，遂诉请司法鉴定与价款结算。',
      '裁判核心在于区分“合同约定计价方式”的参照适用范围，以及双方对工期延误与质量瑕疵的责任划分。',
    ],
    keyTakeaways: [
      '工程项目全周期应严守签证确认、隐蔽工程验收和阶段性结算对账留痕。',
      '即使合同面临无效风险，完工验收合格记录与过程变更签章仍是确定折价补偿额度的核心证据。',
      '实务研习提示：本页为抽象裁判规则要点摘编，正式出庭或出具文书前须核对权威数据库原文与效力状态。',
    ],
  },
];

const MODE_OPTIONS: Array<{ value: BossKeyMode; label: string }> = [
  { value: 'report', label: '随机报表' },
  { value: 'copywriting', label: '随机文案' },
  { value: 'spc_case', label: '最高院案例' },
];

interface BossKeyOverlayProps {
  mode: BossKeyMode;
  onChangeMode: (mode: BossKeyMode) => void;
  onExit: () => void;
}

export const BossKeyOverlay: React.FC<BossKeyOverlayProps> = ({
  mode,
  onChangeMode,
  onExit,
}) => {
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1000));

  const pickedIndex = useMemo(() => {
    const len =
      mode === 'report'
        ? REPORT_TEMPLATES.length
        : mode === 'copywriting'
        ? COPY_TEMPLATES.length
        : SPC_CASE_TEMPLATES.length;
    return Math.abs(seed) % len;
  }, [mode, seed]);

  const activeTitle =
    mode === 'report'
      ? REPORT_TEMPLATES[pickedIndex].docTitle
      : mode === 'copywriting'
      ? COPY_TEMPLATES[pickedIndex].docTitle
      : SPC_CASE_TEMPLATES[pickedIndex].docTitle;

  useEffect(() => {
    const prev = document.title;
    document.title = activeTitle;
    return () => {
      document.title = prev || '德州扑克';
    };
  }, [activeTitle]);

  return (
    <div className="boss-overlay" role="dialog" aria-modal="true" aria-label="工作文档伪装界面">
      {mode === 'report' && (() => {
        const doc = REPORT_TEMPLATES[pickedIndex];
        return (
          <div className="boss-shell">
            <header className="boss-topbar">
              <div className="boss-topbar-title">
                <span className="boss-app-badge boss-badge-excel">X</span>
                <span>{doc.docTitle.replace(' - 表格', '')}</span>
              </div>
              <span className="boss-meta">{doc.updatedAt}</span>
            </header>
            <div className="boss-ribbon">
              <span>文件</span>
              <span className="is-active">开始</span>
              <span>插入</span>
              <span>数据透视</span>
              <span>公式</span>
              <span>审阅</span>
              <span>视图</span>
            </div>
            <main className="boss-main">
              <div className="boss-kpi-row">
                {doc.kpis.map((k) => (
                  <div key={k.label} className="boss-kpi-card">
                    <span className="boss-kpi-label">{k.label}</span>
                    <strong className="boss-kpi-val">{k.value}</strong>
                    <span className={`boss-kpi-delta ${k.up ? 'is-up' : 'is-down'}`}>{k.delta}</span>
                  </div>
                ))}
              </div>
              <div className="boss-table-wrap">
                <table className="boss-sheet-table">
                  <thead>
                    <tr>
                      <th className="boss-row-num">#</th>
                      {doc.columns.map((col, idx) => (
                        <th key={idx}>{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {doc.rows.map((row, rIdx) => (
                      <tr key={rIdx} className={rIdx === doc.rows.length - 1 ? 'is-total' : ''}>
                        <td className="boss-row-num">{rIdx + 1}</td>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="boss-sheet-tabs">
                <span className="is-active">{doc.sheetName}</span>
                <span>趋势对比</span>
                <span>原始台账</span>
              </div>
            </main>
          </div>
        );
      })()}

      {mode === 'copywriting' && (() => {
        const doc = COPY_TEMPLATES[pickedIndex];
        return (
          <div className="boss-shell">
            <header className="boss-topbar">
              <div className="boss-topbar-title">
                <span className="boss-app-badge boss-badge-doc">W</span>
                <span>{doc.docTitle.replace(' - 文档', '')}</span>
              </div>
              <span className="boss-meta">{doc.owner}</span>
            </header>
            <div className="boss-ribbon">
              <span className="is-active">正文</span>
              <span>排版</span>
              <span>批注</span>
              <span>修订</span>
              <span>目录</span>
              <span>导出 PDF</span>
            </div>
            <main className="boss-main boss-doc-page">
              <h1 className="boss-doc-title">{doc.docTitle.replace(' - 文档', '')}</h1>
              <p className="boss-doc-subtitle">{doc.subtitle}</p>
              {doc.sections.map((sec) => (
                <section key={sec.heading} className="boss-doc-section">
                  <h2>{sec.heading}</h2>
                  <p>{sec.body}</p>
                </section>
              ))}
              <section className="boss-doc-section">
                <h2>待办事项跟踪</h2>
                <div className="boss-table-wrap">
                  <table className="boss-sheet-table">
                    <thead>
                      <tr>
                        <th>事项</th>
                        <th>负责团队</th>
                        <th>截止时间</th>
                        <th>状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {doc.actions.map((a) => (
                        <tr key={a.task}>
                          <td>{a.task}</td>
                          <td>{a.owner}</td>
                          <td>{a.due}</td>
                          <td>{a.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </main>
          </div>
        );
      })()}

      {mode === 'spc_case' && (() => {
        const doc = SPC_CASE_TEMPLATES[pickedIndex];
        return (
          <div className="boss-shell">
            <header className="boss-topbar boss-topbar-legal">
              <div className="boss-topbar-title">
                <span className="boss-app-badge boss-badge-legal">法</span>
                <span>最高人民法院裁判规则研习检索</span>
              </div>
              <span className="boss-meta">{doc.category}</span>
            </header>
            <main className="boss-main boss-doc-page">
              <div className="boss-legal-tag">{doc.refTag}</div>
              <h1 className="boss-doc-title">{doc.docTitle.replace(' - 法律文库', '')}</h1>
              <p className="boss-doc-subtitle">{doc.courtLevel} · {doc.category}</p>
              <section className="boss-doc-section">
                <h2>争议焦点</h2>
                <p>{doc.issue}</p>
              </section>
              <section className="boss-doc-section boss-legal-rule-box">
                <h2>裁判要点摘编</h2>
                <p>{doc.ruleSummary}</p>
              </section>
              <section className="boss-doc-section">
                <h2>案情与审查脉络</h2>
                <ul className="boss-legal-list">
                  {doc.factsOutline.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </section>
              <section className="boss-doc-section">
                <h2>实务启示与核查提示</h2>
                <ul className="boss-legal-list">
                  {doc.keyTakeaways.map((k) => (
                    <li key={k}>{k}</li>
                  ))}
                </ul>
              </section>
            </main>
          </div>
        );
      })()}

      <footer className="boss-subtle-footer">
        <div className="boss-footer-modes">
          {MODE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`boss-subtle-btn ${mode === opt.value ? 'is-active' : ''}`}
              onClick={() => onChangeMode(opt.value)}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            className="boss-subtle-btn"
            onClick={() => setSeed((s) => s + 1)}
          >
            换一份
          </button>
        </div>
        <button type="button" className="boss-exit-btn" onClick={onExit}>
          返回 (F2 / Esc)
        </button>
      </footer>
    </div>
  );
};
