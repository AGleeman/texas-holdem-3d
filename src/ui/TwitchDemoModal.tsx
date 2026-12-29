import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  BODY_PART_SEQUENCE,
  createFullBodyParts,
  getHoldPose,
  getIdleTwitchTierPreview,
  getTwitchTierPreview,
} from '../engine/bodyParts.js';
import type { BodyParts } from '../engine/types.js';
import { StickmanRig } from '../scene/StickmanModel.js';

interface TwitchDemoModalProps {
  onClose: () => void;
}

type DemoMode = 'slow' | 'cheat' | 'fast';

const STAGE_OPTIONS = [
  { missing: 0, label: '0 缺（右手持牌）' },
  { missing: 1, label: '1 缺（左手持牌）' },
  { missing: 2, label: '2 缺（右脚夹牌）' },
  { missing: 3, label: '3 缺（左脚夹牌）' },
  { missing: 4, label: '4 缺（鼻子抖动）' },
  { missing: 5, label: '5 缺（右眼单独抖）' },
  { missing: 6, label: '6 缺（左眼单独抖）' },
];

const MODE_META: Record<DemoMode, { title: string; badge: string; desc: string }> = {
  slow: {
    title: '一般慢速抖动',
    badge: '正常干扰 · 非出千',
    desc: '幅度更大、时长更长、频率偏慢，属于自然晃动，不是出千。',
  },
  cheat: {
    title: '出千抖动',
    badge: '真正破绽 · 可指认',
    desc: '幅度更细微、时长短促、频率居中；缺损部位越多越轻微。',
  },
  fast: {
    title: '一般快速抖动',
    badge: '正常干扰 · 非出千',
    desc: '幅度更大、频率明显偏快，属于高频自然颤动，不是出千。',
  },
};

function buildPartsForMissing(missingCount: number): BodyParts {
  const parts = createFullBodyParts();
  for (let i = 0; i < Math.min(missingCount, BODY_PART_SEQUENCE.length); i++) {
    parts[BODY_PART_SEQUENCE[i]] = false;
  }
  return parts;
}

function createSafeDemoRenderer(): THREE.WebGLRenderer {
  try {
    return new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    });
  } catch {
    return new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'low-power',
      failIfMajorPerformanceCaveat: false,
      precision: 'mediump',
    });
  }
}

export const TwitchDemoModal: React.FC<TwitchDemoModalProps> = ({ onClose }) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<StickmanRig | null>(null);
  const timersRef = useRef<number[]>([]);
  const svgAnimRef = useRef<number | null>(null);

  const [missingCount, setMissingCount] = useState(0);
  const [activeMode, setActiveMode] = useState<DemoMode | null>(null);
  const [fallback2d, setFallback2d] = useState(false);
  const [svgOffset, setSvgOffset] = useState({ x: 0, y: 0 });

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const stopSvgAnim = useCallback(() => {
    if (svgAnimRef.current !== null) {
      cancelAnimationFrame(svgAnimRef.current);
      svgAnimRef.current = null;
    }
    setSvgOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    const container = stageRef.current;
    if (!container) return;

    let disposed = false;
    let renderer: THREE.WebGLRenderer | null = null;
    let rafId = 0;
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };

    try {
      renderer = createSafeDemoRenderer();
    } catch {
      setFallback2d(true);
      return;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1613);
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 20);
    camera.position.set(0.45, 1.45, 2.35);
    camera.lookAt(0, 0.95, 0.1);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
    container.appendChild(renderer.domElement);

    const hemi = new THREE.HemisphereLight(0xfffbeb, 0x1e293b, 0.95);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff3c4, 1.6);
    key.position.set(1.8, 3.2, 2.4);
    scene.add(key);
    const fill = new THREE.PointLight(0x7dd3fc, 4.0, 10);
    fill.position.set(-2.2, 2.0, 1.8);
    scene.add(fill);

    // Subtle dark felt tabletop rim directly in front of the opponent stickman
    const feltGeo = new THREE.BoxGeometry(2.4, 0.08, 0.9);
    const feltMat = new THREE.MeshStandardMaterial({ color: 0x0f5132, roughness: 0.86 });
    const felt = new THREE.Mesh(feltGeo, feltMat);
    felt.position.set(0, 0.72, 0.82);
    scene.add(felt);
    geometries.push(feltGeo);
    materials.push(feltMat);

    const rimGeo = new THREE.BoxGeometry(2.44, 0.1, 0.08);
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x4a2511, roughness: 0.45 });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.set(0, 0.73, 0.36);
    scene.add(rim);
    geometries.push(rimGeo);
    materials.push(rimMat);

    const rig = new StickmanRig(0, false);
    rigRef.current = rig;
    const initParts = buildPartsForMissing(0);
    rig.applyState(initParts, getHoldPose(initParts), 2, null, false, false, false, false);
    scene.add(rig.root);

    const clock = new THREE.Clock();
    const animate = () => {
      if (disposed || !renderer) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      rig.update(dt, clock.elapsedTime);
      renderer.render(scene, camera);
    };
    animate();

    const onResize = () => {
      if (disposed || !renderer || !container) return;
      const nw = Math.max(1, container.clientWidth);
      const nh = Math.max(1, container.clientHeight);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      rig.dispose();
      rigRef.current = null;
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      if (renderer) {
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      }
    };
  }, []);

  useEffect(() => {
    const rig = rigRef.current;
    if (!rig) return;
    const parts = buildPartsForMissing(missingCount);
    rig.applyState(parts, getHoldPose(parts), 2, null, false, false, false, false);
  }, [missingCount]);

  const playMode = useCallback(
    (mode: DemoMode, tierOverride?: number) => {
      const tier = tierOverride ?? missingCount;
      const prof =
        mode === 'cheat'
          ? getTwitchTierPreview(tier)
          : getIdleTwitchTierPreview(tier, mode);
      setActiveMode(mode);

      if (rigRef.current) {
        rigRef.current.triggerMicroTwitch(
          prof.durationMs,
          prof.amplitude,
          prof.frequency,
          mode === 'cheat' ? 'cheat' : 'idle',
          true
        );
      } else {
        stopSvgAnim();
        const start = performance.now();
        const dur = Math.max(150, prof.durationMs);
        const pxAmp = Math.max(1.5, prof.amplitude * 480);
        const step = (now: number) => {
          const elapsed = now - start;
          if (elapsed >= dur) {
            setSvgOffset({ x: 0, y: 0 });
            svgAnimRef.current = null;
            return;
          }
          const t = elapsed / 1000;
          const env = Math.sin((elapsed / dur) * Math.PI);
          setSvgOffset({
            x: Math.sin(t * prof.frequency * Math.PI * 2) * pxAmp * env,
            y: Math.cos(t * prof.frequency * Math.PI) * pxAmp * 0.35 * env,
          });
          svgAnimRef.current = requestAnimationFrame(step);
        };
        svgAnimRef.current = requestAnimationFrame(step);
      }

      const endTimer = window.setTimeout(() => {
        setActiveMode((cur) => (cur === mode ? null : cur));
      }, prof.durationMs + 280);
      timersRef.current.push(endTimer);
      return prof.durationMs;
    },
    [missingCount, stopSvgAnim]
  );

  const playTripleSequence = useCallback(
    (tierOverride?: number) => {
      clearTimers();
      const tier = tierOverride ?? missingCount;
      const slowMs = playMode('slow', tier);
      const t1 = window.setTimeout(() => {
        const cheatMs = playMode('cheat', tier);
        const t2 = window.setTimeout(() => {
          playMode('fast', tier);
        }, cheatMs + 950);
        timersRef.current.push(t2);
      }, slowMs + 950);
      timersRef.current.push(t1);
    },
    [clearTimers, missingCount, playMode]
  );

  useEffect(() => {
    const autoId = window.setTimeout(() => {
      playTripleSequence(0);
    }, 420);
    timersRef.current.push(autoId);
    return () => {
      clearTimers();
      stopSvgAnim();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const slowProf = getIdleTwitchTierPreview(missingCount, 'slow');
  const cheatProf = getTwitchTierPreview(missingCount);
  const fastProf = getIdleTwitchTierPreview(missingCount, 'fast');
  const profiles: Record<DemoMode, typeof cheatProf> = {
    slow: slowProf,
    cheat: cheatProf,
    fast: fastProf,
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>出千抖动演示窗口（提前熟悉破绽）</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <p className="modal-desc" style={{ marginTop: 0 }}>
          对局中对手平时会有明显更慢或更快的自然抖动干扰；真正出千时，仅当前拿牌部位（或鼻子／单眼）会出现幅度更轻、频率居中的短促微抖。
        </p>

        <div className="demo-stage-wrap">
          {!fallback2d ? (
            <div ref={stageRef} className="demo-stage" />
          ) : (
            <div className="demo-stage demo-2d-fallback">
              <svg viewBox="0 0 220 200" width="220" height="200" aria-label="2D火柴人抖动演示">
                <circle cx="110" cy="48" r="22" fill="none" stroke="#f8fafc" strokeWidth="5" />
                <circle cx="102" cy="44" r="3" fill="#f8fafc" />
                <circle cx="118" cy="44" r="3" fill="#f8fafc" />
                <line x1="110" y1="70" x2="110" y2="128" stroke="#f8fafc" strokeWidth="6" strokeLinecap="round" />
                <line x1="110" y1="88" x2="146" y2="118" stroke="#f8fafc" strokeWidth="5" strokeLinecap="round" />
                <g transform={`translate(${svgOffset.x.toFixed(1)}, ${svgOffset.y.toFixed(1)})`}>
                  <line x1="110" y1="88" x2="72" y2="118" stroke="#fde047" strokeWidth="5" strokeLinecap="round" />
                  <rect x="52" y="106" width="24" height="34" rx="4" fill="#1e293b" stroke="#fbbf24" strokeWidth="2" />
                </g>
                <rect x="20" y="138" width="180" height="14" rx="4" fill="#0f5132" stroke="#4a2511" strokeWidth="3" />
              </svg>
            </div>
          )}

          {activeMode && (
            <div className={`demo-mode-badge mode-${activeMode}`}>
              正在播放：{MODE_META[activeMode].title}（{MODE_META[activeMode].badge}）
            </div>
          )}
        </div>

        <div className="demo-tier-row">
          {STAGE_OPTIONS.map((opt) => (
            <button
              key={opt.missing}
              type="button"
              className={`btn btn-xs ${missingCount === opt.missing ? 'btn-gold' : 'btn-ghost'}`}
              onClick={() => {
                clearTimers();
                setActiveMode(null);
                setMissingCount(opt.missing);
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="demo-controls-row">
          <button
            type="button"
            className={`btn btn-sm ${activeMode === 'slow' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => {
              clearTimers();
              playMode('slow');
            }}
          >
            一般慢速抖动
          </button>
          <button
            type="button"
            className={`btn btn-sm ${activeMode === 'cheat' ? 'btn-danger' : 'btn-cheat'}`}
            onClick={() => {
              clearTimers();
              playMode('cheat');
            }}
          >
            出千抖动（破绽）
          </button>
          <button
            type="button"
            className={`btn btn-sm ${activeMode === 'fast' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => {
              clearTimers();
              playMode('fast');
            }}
          >
            一般快速抖动
          </button>
          <button
            type="button"
            className="btn btn-gold btn-sm"
            onClick={() => playTripleSequence()}
          >
            三连对比播放
          </button>
        </div>

        <div className="demo-legend-grid">
          {(['slow', 'cheat', 'fast'] as DemoMode[]).map((mode) => {
            const p = profiles[mode];
            return (
              <div
                key={mode}
                className={`demo-legend-item mode-${mode} ${activeMode === mode ? 'is-active' : ''}`}
              >
                <div className="demo-legend-head">
                  <strong>{MODE_META[mode].title}</strong>
                  <span>{MODE_META[mode].badge}</span>
                </div>
                <p>{MODE_META[mode].desc}</p>
                <div className="demo-legend-meta">
                  幅度 {p.amplitude.toFixed(4)} · 时长 {p.durationMs}ms · 频率 {p.frequency}
                </div>
              </div>
            );
          })}
        </div>

        <div className="modal-footer">
          <span className="sb-hint">以上参数与正式牌局内 3D 模型完全一致</span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            知道了，开始玩
          </button>
        </div>
      </div>
    </div>
  );
};
