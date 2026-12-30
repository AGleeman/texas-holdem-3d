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
              <li><strong>自动分配座位与离场奖惩：</strong>进入房间后系统自动分配座位（入座后固定原位，不可换位）；盈利离场可获得<strong>赢家币</strong>用于商店购买互动道具；若输钱或出局离开，会被<strong>装进麻袋、棍子打晕带走</strong>，并在下次入座时获赠一杯免费烈酒！</li>
              <li><strong>不限时房间留座串桌：</strong>在出牌不限时房间中，等待他人思考时可点击顶部「<strong>留座去别桌</strong>」保留原座位并前往大厅或其他房间游玩；一旦该房间轮到你的回合，游戏内会即时弹出提示并播放提示音，可一键离开当前房间返回原座位出牌。</li>
            </ul>
          </section>
          <section>
            <h3>二、暗中换牌与贿赂荷官发牌</h3>
            <ul>
              <li><strong>暗中换牌：</strong>偷换自己的底牌，<strong>不限回合次数随时可换</strong>（每次换牌仍会触发细微破绽，可被他人指认）。</li>
              <li><strong>贿赂荷官：</strong>专注操控发牌——<strong>指定下张公共牌</strong> / <strong>荷官暗发好牌</strong> / <strong>偷窥暗牌</strong>，<strong>不限回合次数随时可贿赂</strong>（每次同样触发细微破绽）。若本轮有多人同时贿赂荷官，荷官只帮<strong>出价最高者</strong>，并在下一轮开始前把其他人的筹码<strong>悄悄退回</strong>。</li>
              <li><strong>QTE 操作：</strong>电脑端按<strong>空格键</strong>，手机端<strong>直接轻触 QTE 区域或底部按钮</strong>即可触发。</li>
              <li><strong>部位挂钩干扰（卡牌始终清晰）：</strong>缺右手微抖、缺双手抖动+轻度晃动、缺一只脚重度抖动+中度晃动、缺双脚抖动+旋转。</li>
              <li><strong>出千破绽与干扰：</strong>平时玩家手部会有全端同步的自然慢／快晃动，也可点击「<strong>主动晃手</strong>」（快捷键 <strong>F</strong>）主动晃手迷惑对手（不计作出千）；真正出千则是幅度更轻、频率居中的短促局部微抖（依次对应右手、左手、右脚、左脚、鼻子、右眼、左眼单独抖动）。</li>
            </ul>
          </section>
          <section>
            <h3>三、洗切、赎回、失明与砍头</h3>
            <ul>
              <li><strong>洗切身体部位换筹码：</strong>固定顺序 右手 → 左手 → 右脚 → 左脚 → 鼻子 → 右眼 → 左眼。</li>
              <li><strong>赎回系统：</strong>可自由挑选<strong>任意特定缺失部位</strong>花筹码赎回（价格略高于洗切），立即消除对应 QTE 干扰或恢复视野。</li>
              <li><strong>误报惩罚与时效：</strong>作弊指认<strong>仅限在本手牌内（翻前至摊牌结算结束前）提出</strong>，一旦开始下一手牌，上一手的出千记录即告清零，不可跨手指控；误报不扣筹码而是失去下一部位，<strong>双目失明后指认失败将直接被砍头，游戏结束！</strong></li>
            </ul>
          </section>
          <section>
            <h3>四、道具互动、酒水与眩晕</h3>
            <ul>
              <li><strong>赢家商店与局内互动：</strong>大厅「赢家商店」可用盈利所得的<strong>赢家币</strong>购买道具（赢家币按 1000 筹码基准折算，防高额局刷币）；牌桌内点「互动 / 点酒」也可直接用<strong>筹码</strong>购买（物价随本局开局筹码同比例浮动）——<strong>鲜花</strong>（开心雀跃+花瓣）、<strong>请喝咖啡</strong>（英式优雅端杯姿势）、<strong>泼咖啡</strong>（咖啡渍溅满身变脏）、<strong>臭鸡蛋</strong>（蛋清蛋黄糊身上）、<strong>拖鞋</strong>（砸到头顶挠头）。</li>
              <li><strong>输家免费烈酒：</strong>输钱离场后，下次入座时由服务生免费送上一杯烈酒（伏特加、金酒、威士忌、真露等），提示「可能会为这场牌局加一点好运」，实际喝下后只会<strong>逐渐眩晕约 3 分钟</strong>（无运气加成，2D 卡牌与操作按钮始终清晰可读）。</li>
              <li><strong>鸡尾酒（筹码点单）：</strong>在「酒吧点酒」点马提尼、莫吉托等鸡尾酒后，<strong>服务生会端酒送到桌边</strong>；饮下后轻微眩晕 <strong>1 分钟</strong>，但期间<strong>出千 QTE 显著稳定</strong>（抖动与晃动大幅减轻、贿赂绿区变宽）。</li>
              <li><strong>老板键（快捷键 F2）：</strong>顶部可预设切换为<strong>随机报表 / 随机文案 / 最高院案例</strong>；触发后立即离席（不卡住他人牌局）。若仅自动扣除大小盲且全桌尚未有人行动，将<strong>取消盲注并重开本手、重新决定大小盲</strong>（在线不足 2 人则退还盲注回到等待）；若本人仅下盲注未行动但已有他人行动，则<strong>取消并退还本人盲注</strong>；已主动下注或其他情形下则本手<strong>自动托管（无人加注自动过牌，他人加注自动弃牌）</strong>。其他玩家会看到绅士一拳放倒捆手拖走；返回时按剩余肢体状况分别以<strong>手脚并用（有手）</strong>、<strong>下蹲蹦（没手有脚）</strong>或<strong>滚动（没手没脚）</strong>回到原座位。</li>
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
