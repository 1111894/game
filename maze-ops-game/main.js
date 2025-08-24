(() => {
  "use strict";

  /**
   * Core types
   */
  /** @typedef {{ food: number, tools: number, weightPenalty: number, key: boolean, tangramShards: number, rope: number, stone: number, cloth: number, specialTool: number, medkit: number }} Inventory */

  /**
   * Global game state
   */
  class GameState {
    /**
     * @param {{ stepIndex?: number, inventory?: Inventory, logs?: string[], rngSeed?: number, doorOpened?: boolean, tangramSolved?: boolean, route?: 'A'|'B'|null, greedyPicks?: string[], npcFair?: boolean }} [init]
     */
    constructor(init) {
      const defaults = {
        stepIndex: 0,
        inventory: {
          food: 0,
          tools: 0,
          weightPenalty: 0,
          key: false,
          tangramShards: 0,
          rope: 0,
          stone: 0,
          cloth: 0,
          specialTool: 0,
          medkit: 0,
        },
        logs: [],
        rngSeed: Math.floor(Math.random() * 1_000_000),
        doorOpened: false,
        tangramSolved: false,
        route: null,
        greedyPicks: [],
        npcFair: false,
      };
      Object.assign(this, defaults, init || {});
    }
  }

  /** Simple rng wrapper (mulberry32) for reproducibility within a run */
  function createRng(seed) {
    let s = seed >>> 0;
    return () => {
      s |= 0; s = s + 0x6D2B79F5 | 0;
      let t = Math.imul(s ^ s >>> 15, 1 | s);
      t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  const app = document.getElementById("main");
  const sidebar = document.getElementById("sidebar");

  /**
   * Render helpers
   */
  function renderSidebar(state) {
    const steps = [
      { name: "开局物资", key: "inventory" },
      { name: "岔路选择", key: "route" },
      { name: "限时捡物", key: "greedy" },
      { name: "组合开锁", key: "combo" },
      { name: "七巧板", key: "tangram" },
      { name: "NPC分配", key: "npc" },
      { name: "出口", key: "exit" },
    ];

    const itemsHtml = steps.map((step, idx) => {
      const isActive = idx === state.stepIndex;
      const isDone = idx < state.stepIndex;
      return `
        <div class="step ${isActive ? 'active' : ''} ${isDone ? 'done' : ''}">
          <div class="dot"></div>
          <div>${idx + 1}. ${step.name}</div>
        </div>
      `;
    }).join("");

    sidebar.innerHTML = `
      <div class="card">
        <h2>进度</h2>
        <div class="progress">${itemsHtml}</div>
      </div>
      <div class="card">
        <h2>资源</h2>
        <div class="stat-grid">
          <div class="stat"><div class="label">食物</div><div class="value">${state.inventory.food}</div></div>
          <div class="stat"><div class="label">工具</div><div class="value">${state.inventory.tools}</div></div>
          <div class="stat"><div class="label">重量惩罚</div><div class="value">${state.inventory.weightPenalty}</div></div>
          <div class="stat"><div class="label">钥匙</div><div class="value">${state.inventory.key ? '有' : '无'}</div></div>
          <div class="stat"><div class="label">七巧碎片</div><div class="value">${state.inventory.tangramShards}</div></div>
          <div class="stat"><div class="label">绳子/石头/布/特</div><div class="value">${state.inventory.rope}/${state.inventory.stone}/${state.inventory.cloth}/${state.inventory.specialTool}</div></div>
        </div>
        <p class="note">重量越大，移动时的额外消耗越高。</p>
      </div>
      <div class="card">
        <h2>事件记录</h2>
        <div class="list" style="max-height:220px; overflow:auto;">
          ${state.logs.slice(-12).map(l => `<div class="item"><div>${l}</div></div>`).join("")}
        </div>
      </div>
    `;
  }

  /**
   * Step renderers
   */
  function renderInventorySelection(state) {
    app.innerHTML = `
      <div class="card">
        <h2>开局物资选择（库存/报童模型意象）</h2>
        <p>进入迷宫前，选择携带的食物与工具数量。携带越多越重，会带来移动消耗的<strong>重量惩罚</strong>（0-2）。
        食物用于行进，工具用于开路/特殊事件。</p>
        <div class="row">
          <div class="col">
            <label>食物数量</label>
            <input id="foodInput" type="range" min="0" max="12" step="1" value="6" />
            <div><span class="badge" id="foodVal">6</span></div>
          </div>
          <div class="col">
            <label>工具数量</label>
            <input id="toolInput" type="range" min="0" max="8" step="1" value="3" />
            <div><span class="badge" id="toolVal">3</span></div>
          </div>
        </div>
        <p class="note">提示：最优带量并不唯一。你可以将此视为一次临界比率选择：带多可能浪费（重量惩罚），带少可能缺货（途中不足）。</p>
        <div class="row">
          <button class="primary" id="confirmBtn">开始闯关</button>
        </div>
      </div>
    `;

    const foodInput = document.getElementById("foodInput");
    const toolInput = document.getElementById("toolInput");
    const foodVal = document.getElementById("foodVal");
    const toolVal = document.getElementById("toolVal");

    const update = () => {
      foodVal.textContent = String(foodInput.value);
      toolVal.textContent = String(toolInput.value);
    };
    foodInput.addEventListener("input", update);
    toolInput.addEventListener("input", update);

    document.getElementById("confirmBtn").addEventListener("click", () => {
      const food = Number(foodInput.value);
      const tools = Number(toolInput.value);
      const totalWeight = food + tools * 1.2;
      const weightPenalty = Math.min(2, Math.max(0, Math.floor(totalWeight / 10)));
      state.inventory.food = food;
      state.inventory.tools = tools;
      state.inventory.weightPenalty = weightPenalty;
      state.logs.push(`开局携带 食物${food}、工具${tools}，重量惩罚${weightPenalty}`);
      state.stepIndex = 1;
      render(state);
    });
  }

  function renderRouteChoice(state) {
    app.innerHTML = `
      <div class="card">
        <h2>岔路选择（0-1 规划意象）</h2>
        <p>前方有两条路可选：</p>
        <div class="list">
          <div class="item">
            <div>
              <div><strong>A路</strong>：消耗 2 点食物（受重量惩罚影响），有 60% 概率捡到 <span class="badge">钥匙</span></div>
              <div class="meta">若有钥匙，可在后续减少工具消耗</div>
            </div>
            <button data-route="A" class="primary">走A路</button>
          </div>
          <div class="item">
            <div>
              <div><strong>B路</strong>：消耗 1 点工具（受重量惩罚影响），有 60% 概率捡到 <span class="badge">七巧板碎片</span></div>
              <div class="meta">碎片可在七巧板环节降低目标要求</div>
            </div>
            <button data-route="B" class="primary">走B路</button>
          </div>
        </div>
        <p class="note">你需要根据当前资源做二选一决策。</p>
      </div>
    `;

    app.querySelectorAll("button[data-route]").forEach(btn => {
      btn.addEventListener("click", () => {
        const route = btn.getAttribute("data-route");
        const rng = createRng(state.rngSeed + state.stepIndex);
        if (route === "A") {
          const cost = 2 + state.inventory.weightPenalty;
          state.inventory.food = Math.max(0, state.inventory.food - cost);
          const gotKey = rng() < 0.6;
          if (gotKey) state.inventory.key = true;
          state.logs.push(`选择A路：消耗食物${cost}，${gotKey ? '获得钥匙' : '未获得钥匙'}`);
          state.route = 'A';
        } else {
          const cost = 1 + Math.floor(state.inventory.weightPenalty / 2);
          state.inventory.tools = Math.max(0, state.inventory.tools - cost);
          const gotShard = rng() < 0.6;
          if (gotShard) state.inventory.tangramShards += 1;
          state.logs.push(`选择B路：消耗工具${cost}，${gotShard ? '获得碎片' : '未获得碎片'}`);
          state.route = 'B';
        }
        state.stepIndex = 2;
        render(state);
      });
    });
  }

  function renderGreedyLoot(state) {
    // Generate loot set deterministically
    const rng = createRng(state.rngSeed + 999);
    const pool = [
      { id: 'big_food', name: '大份食物(+3)', value: 7 },
      { id: 'rope', name: '绳子', value: 6 },
      { id: 'stone', name: '石头', value: 4 },
      { id: 'cloth', name: '布料', value: 3 },
      { id: 'special', name: '特殊工具', value: 8 },
      { id: 'medkit', name: '医疗包', value: 5 },
      { id: 'food', name: '食物(+1)', value: 2 },
    ];
    const loot = pool
      .map(item => ({ ...item, score: item.value + Math.floor(rng()*3) }))
      .sort((a,b) => b.score - a.score);

    const picked = new Set();

    const renderList = () => {
      const itemsHtml = loot.map(item => `
        <div class="item">
          <div>
            <div>${item.name}</div>
            <div class="meta">价值评分：${item.score}</div>
          </div>
          <div class="row">
            <button data-pick="${item.id}" ${picked.has(item.id) ? 'disabled' : ''}>拾取</button>
          </div>
        </div>
      `).join("");

      app.innerHTML = `
        <div class="card">
          <h2>限时捡物（贪婪思想）</h2>
          <p>背包只能装 <strong>3</strong> 件。经验法则：每次选当前最优（价值高）。</p>
          <div class="list">${itemsHtml}</div>
          <div class="row">
            <button id="autoGreedy" class="ghost">按价值贪婪挑选</button>
            <button id="confirmLoot" class="primary" ${picked.size === 3 ? '' : 'disabled'}>带上这些</button>
          </div>
          <p class="note">已选：${[...picked].join(', ') || '无'}</p>
        </div>
      `;

      app.querySelectorAll("button[data-pick]").forEach(btn => {
        btn.addEventListener("click", () => {
          const id = btn.getAttribute("data-pick");
          if (picked.size >= 3) return;
          picked.add(id);
          renderList();
        });
      });
      document.getElementById("autoGreedy").addEventListener("click", () => {
        picked.clear();
        for (const item of loot.slice(0,3)) picked.add(item.id);
        renderList();
      });
      document.getElementById("confirmLoot").addEventListener("click", () => {
        const picks = [...picked];
        state.greedyPicks = picks;
        picks.forEach(id => {
          if (id === 'big_food') state.inventory.food += 3;
          if (id === 'food') state.inventory.food += 1;
          if (id === 'rope') state.inventory.rope += 1;
          if (id === 'stone') state.inventory.stone += 1;
          if (id === 'cloth') state.inventory.cloth += 1;
          if (id === 'special') state.inventory.specialTool += 1;
          if (id === 'medkit') state.inventory.medkit += 1;
        });
        state.logs.push(`限时捡物：${picks.join(', ')}`);
        state.stepIndex = 3;
        render(state);
      });
    };

    renderList();
  }

  function renderComboDoor(state) {
    const pairs = {
      'rope+stone': 0.8,
      'cloth+stone': 0.5,
      'rope+cloth': 0.4,
      'special+stone': 0.9,
      'special+rope': 0.85,
    };
    const inventoryItems = [];
    if (state.inventory.rope > 0) inventoryItems.push('rope');
    if (state.inventory.stone > 0) inventoryItems.push('stone');
    if (state.inventory.cloth > 0) inventoryItems.push('cloth');
    if (state.inventory.specialTool > 0) inventoryItems.push('special');

    app.innerHTML = `
      <div class="card">
        <h2>组合开锁（组合优化）</h2>
        <p>选择两件道具组合尝试开锁。不同组合成功率不同。</p>
        <div class="row">
          <select id="sel1"></select>
          <select id="sel2"></select>
          <button id="tryBtn" class="primary">尝试开锁</button>
        </div>
        <p class="note">建议选择成功率更高的组合，避免浪费道具。</p>
        <div id="prob" class="hint"></div>
      </div>
    `;

    const sel1 = document.getElementById('sel1');
    const sel2 = document.getElementById('sel2');
    const prob = document.getElementById('prob');

    function populate(select) {
      select.innerHTML = inventoryItems.map(x => `<option value="${x}">${x}</option>`).join("");
    }
    populate(sel1); populate(sel2);

    function getProb() {
      const a = sel1.value; const b = sel2.value;
      if (!a || !b || a === b) return 0;
      const key1 = `${a}+${b}`; const key2 = `${b}+${a}`;
      return pairs[key1] || pairs[key2] || 0.1;
    }

    function updateProb() {
      const p = getProb();
      prob.textContent = p > 0 ? `当前组合成功率约 ${(p*100).toFixed(0)}%` : '';
    }
    sel1.addEventListener('change', updateProb);
    sel2.addEventListener('change', updateProb);
    updateProb();

    document.getElementById('tryBtn').addEventListener('click', () => {
      const a = sel1.value; const b = sel2.value;
      if (!a || !b || a === b) return;
      const p = getProb();
      // consume items
      if (a === 'rope') state.inventory.rope -= 1;
      if (a === 'stone') state.inventory.stone -= 1;
      if (a === 'cloth') state.inventory.cloth -= 1;
      if (a === 'special') state.inventory.specialTool -= 1;
      if (b === 'rope') state.inventory.rope -= 1;
      if (b === 'stone') state.inventory.stone -= 1;
      if (b === 'cloth') state.inventory.cloth -= 1;
      if (b === 'special') state.inventory.specialTool -= 1;

      const rng = createRng(state.rngSeed + 12345 + state.stepIndex);
      const success = rng() < p;
      if (success) {
        state.logs.push(`组合开锁成功：${a}+${b}`);
        state.doorOpened = true;
        state.stepIndex = 4;
      } else {
        state.logs.push(`组合开锁失败：${a}+${b}`);
        // fallback: 如果之前拿到钥匙，可直接开门
        if (state.inventory.key) {
          state.logs.push('使用钥匙直接开门');
          state.doorOpened = true;
          state.stepIndex = 4;
        } else {
          // 未成功则额外消耗 1 食物作为等待成本
          const extra = 1 + Math.floor(state.inventory.weightPenalty / 2);
          state.inventory.food = Math.max(0, state.inventory.food - extra);
          state.logs.push(`等待导致额外消耗食物${extra}，可再次尝试`);
        }
      }
      render(state);
    });
  }

  function renderTangram(state) {
    // A simplified covering problem: reach target area with minimal pieces
    const baseTarget = 8;
    const shardReduction = Math.min(2, state.inventory.tangramShards);
    const target = Math.max(4, baseTarget - shardReduction);
    // pieces: area and count
    const pieces = [
      { id: 'big', area: 4, count: 2 },
      { id: 'mid', area: 2, count: 2 },
      { id: 'small', area: 1, count: 2 },
    ];

    // compute minimal number of pieces (bounded knap/coin change)
    function computeMinPieces(targetArea) {
      const INF = 1e9;
      // dp[area] = min pieces, with bounds handled by multi-iteration
      const dp = new Array(targetArea + 1).fill(INF);
      dp[0] = 0;
      for (const piece of pieces) {
        for (let c = 0; c < piece.count; c++) {
          for (let a = targetArea; a >= piece.area; a--) {
            dp[a] = Math.min(dp[a], dp[a - piece.area] + 1);
          }
        }
      }
      let best = INF;
      for (let a = targetArea; a <= targetArea; a++) best = Math.min(best, dp[a]);
      return best;
    }

    const optimal = computeMinPieces(target);

    const selection = { big: 0, mid: 0, small: 0 };
    function currentArea() { return selection.big*4 + selection.mid*2 + selection.small*1; }
    function currentCount() { return selection.big + selection.mid + selection.small; }

    app.innerHTML = `
      <div class="card">
        <h2>七巧板拼形（线性/资源分配）</h2>
        <p>目标面积：<span class="badge">${target}</span>。请用尽量少的块数达到或超过目标面积。</p>
        <div class="list">
          ${pieces.map(p => `
            <div class="item">
              <div>
                <div>${p.id.toUpperCase()}（面积${p.area}）</div>
                <div class="meta">剩余 ${p.count - selection[p.id]}</div>
              </div>
              <div class="row">
                <button data-dec="${p.id}">-</button>
                <span class="badge" id="cnt_${p.id}">0</span>
                <button data-inc="${p.id}">+</button>
              </div>
            </div>
          `).join("")}
        </div>
        <p>当前面积：<span class="badge" id="curArea">0</span>，使用块数：<span class="badge" id="curCount">0</span>（理论最优 ≈ <span class="badge">${optimal}</span>）</p>
        <div class="row">
          <button id="submitTangram" class="primary" disabled>提交拼法</button>
        </div>
        <p class="note">提示：较大的块通常更接近最优，但未必总是最优（边界/余数）。</p>
      </div>
    `;

    function refresh() {
      document.getElementById('cnt_big').textContent = String(selection.big);
      document.getElementById('cnt_mid').textContent = String(selection.mid);
      document.getElementById('cnt_small').textContent = String(selection.small);
      document.getElementById('curArea').textContent = String(currentArea());
      document.getElementById('curCount').textContent = String(currentCount());
      document.getElementById('submitTangram').disabled = currentArea() < target;
    }

    app.querySelectorAll('button[data-inc]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-inc');
        const piece = pieces.find(p => p.id === id);
        if (!piece) return;
        if (selection[id] < piece.count) {
          selection[id] += 1;
          refresh();
        }
      });
    });
    app.querySelectorAll('button[data-dec]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-dec');
        if (selection[id] > 0) {
          selection[id] -= 1;
          refresh();
        }
      });
    });

    document.getElementById('submitTangram').addEventListener('click', () => {
      const used = currentCount();
      const isOptimal = used <= optimal;
      state.logs.push(`七巧板：面积${currentArea()}，使用${used}块（最优≈${optimal}）${isOptimal ? ' 达到最优' : ''}`);
      if (!isOptimal) {
        // penalty if far from optimal
        const penalty = Math.max(0, used - optimal);
        state.inventory.food = Math.max(0, state.inventory.food - penalty);
        if (penalty > 0) state.logs.push(`拼装耗时，额外消耗食物 ${penalty}`);
      }
      state.tangramSolved = true;
      state.stepIndex = 5;
      render(state);
    });

    refresh();
  }

  function renderNpcShare(state) {
    // classic fair division feasibility: 6 breads to 3 NPCs, each at least 1
    app.innerHTML = `
      <div class="card">
        <h2>NPC 分物资（公平/可行性）</h2>
        <p>请将 <span class="badge">6 个面包</span> 分给 3 位 NPC，每人至少 1 个。</p>
        <div class="row">
          <div class="col">
            <label>A</label>
            <input id="a" type="number" min="0" max="6" value="2" />
          </div>
          <div class="col">
            <label>B</label>
            <input id="b" type="number" min="0" max="6" value="2" />
          </div>
          <div class="col">
            <label>C</label>
            <input id="c" type="number" min="0" max="6" value="2" />
          </div>
        </div>
        <p id="msg" class="note"></p>
        <div class="row">
          <button id="submitShare" class="primary">提交分配</button>
        </div>
      </div>
    `;

    const a = document.getElementById('a');
    const b = document.getElementById('b');
    const c = document.getElementById('c');
    const msg = document.getElementById('msg');

    function validate() {
      const va = Number(a.value), vb = Number(b.value), vc = Number(c.value);
      const total = va + vb + vc;
      const feasible = total === 6 && va >= 1 && vb >= 1 && vc >= 1;
      msg.textContent = feasible ? '可行且满足下界约束。' : '不可行：需要总和为6且每人至少1个。';
      return feasible;
    }
    a.addEventListener('input', validate);
    b.addEventListener('input', validate);
    c.addEventListener('input', validate);
    validate();

    document.getElementById('submitShare').addEventListener('click', () => {
      const ok = validate();
      if (ok) {
        state.logs.push(`NPC分配成功：A${a.value} B${b.value} C${c.value}`);
        state.npcFair = true;
        state.stepIndex = 6;
        render(state);
      } else {
        state.logs.push('NPC分配失败（不可行），尝试重新分配');
        render(state);
      }
    });
  }

  function renderExit(state) {
    app.innerHTML = `
      <div class="card">
        <h2>出口</h2>
        <p>你成功穿过迷宫！复盘如下：</p>
        <ul>
          <li>开局：食物${state.inventory.food}（当前剩余），工具${state.inventory.tools}（当前剩余），重量惩罚${state.inventory.weightPenalty}</li>
          <li>岔路：选择${state.route} 路；钥匙：${state.inventory.key ? '有' : '无'}；七巧碎片：${state.inventory.tangramShards}</li>
          <li>组合门：${state.doorOpened ? '已打开' : '未打开（备用方案）'}</li>
          <li>七巧板：${state.tangramSolved ? '完成' : '未完成'}</li>
          <li>NPC分配：${state.npcFair ? '可行' : '未达成'}</li>
        </ul>
        <div class="row">
          <button id="restart" class="ghost">再来一局</button>
        </div>
        <p class="hint">思考：如果把“重量惩罚”视作持有成本、把“途中不足”视作缺货成本，你会如何选择开局带量？</p>
      </div>
    `;
    document.getElementById('restart').addEventListener('click', () => {
      state.stepIndex = 0;
      state.inventory = {
        food: 0, tools: 0, weightPenalty: 0, key: false, tangramShards: 0,
        rope: 0, stone: 0, cloth: 0, specialTool: 0, medkit: 0,
      };
      state.logs = [];
      state.doorOpened = false;
      state.tangramSolved = false;
      state.route = null;
      state.greedyPicks = [];
      state.npcFair = false;
      state.rngSeed = Math.floor(Math.random() * 1_000_000);
      render(state);
    });
  }

  /**
   * Main render dispatcher
   */
  function render(state) {
    renderSidebar(state);
    switch (state.stepIndex) {
      case 0: return renderInventorySelection(state);
      case 1: return renderRouteChoice(state);
      case 2: return renderGreedyLoot(state);
      case 3: return renderComboDoor(state);
      case 4: return renderTangram(state);
      case 5: return renderNpcShare(state);
      case 6: return renderExit(state);
      default: state.stepIndex = 0; return renderInventorySelection(state);
    }
  }

  // Bootstrap
  const state = new GameState();
  render(state);
})();