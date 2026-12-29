import React from 'react';

interface RulesModalProps {
  onClose: () => void;
}

export const RulesModal: React.FC<RulesModalProps> = ({ onClose }) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>游戏规则说明</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="rules-body">
          <section>
            <h3>一、开房与基础操作</h3>
            <ul>
              <li>开房时可自定义<strong>初始筹码</strong>、<strong>大厅持续时间</strong>（如 1 小时，到点自动封桌）、<strong>人齐自动发牌</strong>以及<strong>出牌限时</strong>（超时自动过牌或弃牌；人数不足或无人时不计时）；每手牌摊牌后荷官会停顿约 5 秒自动发下一手。</li>
              <li><strong>中途退出处理：</strong>牌局进行中有玩家退出会视作该玩家弃牌，已投入底池的筹码继续保留；若场上仍有多名未弃牌玩家则继续对局，若只剩 1 名未弃牌玩家则由其直接赢得底池并回到等待入座状态。</li>
              <li><strong>部分赢余带入与上限：</strong>一局结束后，新赢筹码按 <strong>50%</strong> 折算带入下一局，且不超过该房间的带入上限（默认最多基础初始筹码的 50%，房主／服主可调），防止筹码滚雪球失衡；房间设置还支持调整 <strong>AI 抓出千等级（低／中／高）</strong>。</li>
              <li>鼠标左右拖动、手机滑屏或按 <strong>A / D</strong> 转头观察其他玩家与墙上趣味海报；按 <strong>Tab</strong> 打开计分榜查看水上/水下与各玩家缺失部位。</li>
              <li><strong>席位烙印与离场契约：</strong>推门确认后魔鬼会打上座位号烙印并锁定原位，入座后不可离座或换位；若未盈利（非水上）就退出牌局，离场时会被魔鬼收走灵魂。</li>
            </ul>
          </section>
          <section>
            <h3>二、暗中换牌与贿赂荷官发牌</h3>
            <ul>
              <li><strong>暗中换牌：</strong>偷换自己的底牌，<strong>不限回合次数随时可换</strong>（每次换牌仍会触发细微破绽，可被他人指认）。</li>
              <li><strong>贿赂荷官：</strong>专注操控发牌——<strong>指定下张公共牌</strong> / <strong>荷官暗发好牌</strong> / <strong>偷窥暗牌</strong>。</li>
              <li><strong>QTE 操作：</strong>电脑端按<strong>空格键</strong>，手机端<strong>直接轻触 QTE 区域或底部按钮</strong>即可触发。</li>
              <li><strong>部位挂钩干扰（卡牌始终清晰）：</strong>缺右手微抖、缺双手抖动+轻度晃动、缺一只脚重度抖动+中度晃动、缺双脚抖动+旋转。</li>
              <li><strong>出千破绽与干扰：</strong>平时自然抖动幅度更明显、节奏很慢或很快；出千破绽则是幅度更小、节奏居中的局部微抖（依次对应右手、左手、右脚、左脚、鼻子、右眼、左眼单独抖动）。</li>
            </ul>
          </section>
          <section>
            <h3>三、洗切、赎回、失明与砍头</h3>
            <ul>
              <li><strong>洗切身体部位换筹码：</strong>固定顺序 右手 → 左手 → 右脚 → 左脚 → 鼻子 → 右眼 → 左眼。</li>
              <li><strong>赎回系统：</strong>可自由挑选<strong>任意特定缺失部位</strong>花筹码赎回（价格略高于洗切），立即消除对应 QTE 干扰或恢复视野。</li>
              <li><strong>误报惩罚：</strong>不扣筹码而是失去下一部位；<strong>双目失明后指认失败将直接被砍头，游戏结束！</strong></li>
            </ul>
          </section>
        </div>
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>知道了</button>
        </div>
      </div>
    </div>
  );
};
