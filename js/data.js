/* 카드체스 MVP — 카드·영웅·덱·기본 설정 데이터
 * 기획서 「카드체스 MVP 통합 기획서」 4·5·7장 기준. 수치는 모두 첫 테스트용 임시값이다.
 * 스탯 순서: 비용/공격력/체력/사거리/이동거리 */
(function (root) {
  'use strict';

  // 미정 항목은 기획서 7장의 임시 기본값을 쓴다. 로비의 '룰 설정'에서 바꿀 수 있다.
  const DEFAULT_CFG = {
    apByTurn: [1, 2, 3],   // 확정: 1턴 1, 2턴 2, 3턴부터 3
    apCap: 5,              // 투자 포함 보유 가능한 최대 행동권
    actionCost: 1,         // '행동' 비용
    upgradeCost: 1,        // '강화' 비용
    manualOncePerPiece: true, // 같은 기물은 한 턴에 '행동' 1번
    handStart: 3,
    mulligan: 1,
    handMax: 8,            // 확정
    placeBudget: 2,        // 확정: 초기 배치 비용 합계
    kingAtk: 1, kingHp: 20, kingRng: 1,
    kingManualMove: 1,     // 왕은 '행동'으로만 1칸 이동
    shrinkStart: 6,        // 이 라운드가 끝날 때 첫 축소
    suddenStart: 8,        // 이 라운드가 끝날 때부터 왕 자동 피해
    suddenDmg: 1, suddenInc: 1,
    tokenCap: 5,           // 확정
    linkbotFuture: true,   // 링크봇 강화가 나중에 내는 로봇에도 적용되는지
    masterUpCost: 1,       // 숙련된 강화! 비용(미정 → 1)
    mergeMult: 1.5,        // 합체 프로토콜: 공·체 = 셋의 합 × 이 값(올림)
    trees: true,           // 클래식 보드 중앙 나무 2그루
    timer: true,
    secPerAp: 20,          // 확정: 기본 행동권 1개당 20초
  };

  const CFG_LABELS = {
    kingHp: ['왕 체력', 5, 40],
    apCap: ['보유 행동권 상한(투자 상한)', 3, 9],
    actionCost: ['행동 비용', 0, 3],
    upgradeCost: ['강화 비용', 0, 3],
    shrinkStart: ['맵 축소 시작 라운드', 2, 20],
    suddenStart: ['서든데스 시작 라운드', 2, 25],
    suddenDmg: ['서든데스 첫 피해', 1, 5],
    tokenCap: ['토큰 상한', 1, 10],
    handStart: ['시작 손패', 1, 6],
    masterUpCost: ['숙련된 강화! 비용', 0, 3],
    mergeMult: ['합체 배수(공·체)', 1, 3, 0.1],
    secPerAp: ['행동권당 초', 5, 60],
  };

  // abil 목록
  //  noAct: 이동·공격 안 함 / multi3: 사거리 안 적 셋까지 공격 / charge: 돌격
  //  mourn: 추모(아군 사망마다 공+1) / linkShare: 링크봇 / deathSkull: 유언 적 왕 뒤 꼬마 해골
  //  deathBomb: 유언 반경 2 적 1 피해
  const CARDS = {
    // ── 체스 ──
    pawn:   { name: '통통 폰', short: '폰', race: 'chess', type: 'unit', cost: 1, atk: 2, hp: 3, rng: 1, mv: 1, link: { hp: 1 }, text: '연결 보너스: 체력 +1' },
    archer: { name: '쏙쏙 궁수', short: '궁', race: 'chess', type: 'unit', cost: 1, atk: 1, hp: 2, rng: 3, mv: 1, link: { rng: 1 }, text: '연결 보너스: 사거리 +1' },
    knight: { name: '깡총 나이트', short: '나', race: 'chess', type: 'unit', cost: 1, atk: 3, hp: 2, rng: 1, mv: 2, link: { atk: 1 }, text: '연결 보너스: 공격력 +1' },
    wall:   { name: '단단 성벽', short: '벽', race: 'chess', type: 'unit', cost: 1, atk: 0, hp: 6, rng: 0, mv: 0, link: { hp: 1 }, abil: ['noAct'], text: '이동·공격하지 않는다. 연결 보너스: 체력 +1' },
    queen:  { name: '퀸', short: '퀸', race: 'chess', type: 'unit', cost: 3, atk: 8, hp: 10, rng: 3, mv: 3, link: { atk: 1, hp: 1 }, hero: true, text: '체스 킹 전용. 연결 보너스: 공격력 +1, 체력 +1' },
    castling: { name: '캐슬링', type: 'spell', cost: 1, target: 'ownChess', hero: true, text: '왕과 아군 체스 기물의 위치를 바꾼다' },

    // ── 로봇 ──
    linkbot:  { name: '링크봇', short: '링', race: 'robot', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, abil: ['linkShare'], text: '이 로봇이 강화될 때마다 이번 게임의 모든 로봇이 같은 강화를 얻는다' },
    smashbot: { name: '와장창봇', short: '와', race: 'robot', type: 'unit', cost: 1, atk: 2, hp: 2, rng: 1, mv: 1, abil: ['multi3'], text: '공격할 때 사거리 안의 적을 셋까지 공격한다' },
    laserbot: { name: '레이저봇', short: '레', race: 'robot', type: 'unit', cost: 1, atk: 3, hp: 1, rng: 2, mv: 1, text: '능력 없음' },
    vroombot: { name: '부릉봇', short: '부', race: 'robot', type: 'unit', cost: 2, atk: 3, hp: 7, rng: 1, mv: 2, abil: ['charge'], text: '돌격: 이번 턴에 이동한 칸 수만큼 공격력 +1' },
    masterup: { name: '숙련된 강화!', type: 'spell', cost: 'cfg', target: 'none', hero: true, mastery: true, text: '이후 강화할 때마다 무작위 스탯 하나가 추가로 N 오른다. 다시 쓰면 새 N으로 덮어쓴다' },
    merge:    { name: '합체 프로토콜', type: 'spell', cost: 3, target: 'robots3', hero: true, text: '이어진 아군 로봇 셋을 하나로 합친다. 공·체는 셋의 합 × 1.5(올림), 사거리 3 고정, 이동은 가장 낮은 값' },
    mergebot: { name: '합체봇', short: '합', race: 'robot', type: 'unit', cost: 0, atk: 0, hp: 0, rng: 3, mv: 1, token: true, nodeck: true, text: '합체 프로토콜로 만들어진 로봇' },

    // ── 언데드 ──
    skeleton: { name: '덜그럭 해골', short: '해', race: 'undead', type: 'unit', cost: 1, atk: 2, hp: 2, rng: 1, mv: 1, abil: ['deathSkull'], text: '유언: 적 왕 한 칸 뒤에 꼬마 해골을 소환한다' },
    summoner: { name: '숙련된 해골 소환사', short: '소', race: 'undead', type: 'unit', cost: 1, atk: 2, hp: 2, rng: 2, mv: 1, mastery: true, deploy: 'summonN', text: '선언: 인접한 칸에 꼬마 해골을 N마리 소환한다' },
    ghoul:    { name: '꼬르륵 구울', short: '구', race: 'undead', type: 'unit', cost: 2, atk: 3, hp: 7, rng: 1, mv: 1, abil: ['mourn'], text: '추모: 아군이 죽을 때마다 공격력 +1' },
    bomb:     { name: '폭폭 해골폭탄', short: '폭', race: 'undead', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, abil: ['deathBomb'], text: '유언: 반경 2칸 안의 적 모두에게 1 피해' },
    minisk:   { name: '꼬마 해골', short: '꼬', race: 'undead', type: 'unit', cost: 0, atk: 1, hp: 1, rng: 1, mv: 1, token: true, nodeck: true, text: '토큰. 덱에 들어가지 않는다' },
    giant:    { name: '왕뼈 거인', short: '거', race: 'undead', type: 'unit', cost: 2, atk: 3, hp: 6, rng: 1, mv: 1, abil: ['giant'], text: '이번 게임에서 죽은 꼬마 해골 하나당 공격력 +1, 체력 +1' },
    harvest:  { name: '영혼 수확', type: 'spell', cost: 1, target: 'ownNonKing', hero: true, text: '아군 기물 하나를 파괴하고 왕의 공격력·체력·사거리 +1, 카드 1장을 뽑는다' },
    wheel:    { name: '해골 수레바퀴', type: 'spell', cost: 2, target: 'dir', hero: true, text: '죽은 아군 언데드 수만큼의 피해로 왕에게서 일직선으로 굴린다. 적에게 닿을 때마다 준 피해만큼 줄어든다' },

    // ── 범용 주문 ──
    gust:  { name: '휘잉 돌풍!', type: 'spell', cost: 1, target: 'enemyUnitDir', text: '적 기물(왕 제외)을 원하는 방향으로 3칸 민다. 막히면 멈춘다' },
    bone:  { name: '살 주고 뼈 치기!', type: 'spell', cost: 1, target: 'anyPieceExhaust', text: '기물 하나에 3 피해. 이 카드와 내 손패 한 장을 소멸시킨다' },
    quake: { name: '와르르 지진!', type: 'spell', cost: 2, target: 'none', text: '왕을 제외한 모든 기물(아군 포함)에게 1 피해' },

    // 왕(영웅 기물)
    king: { name: '왕', short: '왕', type: 'unit', cost: 0, atk: 1, hp: 20, rng: 1, mv: 0, nodeck: true, text: '체력이 0이 되면 패배. \'행동\'으로만 1칸 이동' },
  };

  const HEROES = {
    chessking: {
      name: '체스 킹', race: 'chess', color: '#3b6fd8',
      kingLink: { atk: 2, hp: 1 },
      desc: '이어진 체스 기물 하나당 왕이 공격력 +2, 체력 +1. 퀸과 캐슬링을 쓴다.',
      deck: ['queen', 'castling', 'pawn', 'pawn', 'archer', 'archer', 'knight', 'knight', 'wall', 'gust', 'bone', 'quake'],
    },
    engineer: {
      name: '기술자', race: 'robot', color: '#d8902b',
      desc: '강화와 합체. 링크봇 + 숙련된 강화!로 로봇 전체를 키운다.',
      deck: ['masterup', 'merge', 'linkbot', 'linkbot', 'smashbot', 'smashbot', 'laserbot', 'laserbot', 'vroombot', 'vroombot', 'gust', 'bone'],
    },
    acrobat: {
      name: '해골 곡예사', race: 'undead', color: '#8a52c9',
      desc: '아군의 죽음을 힘으로 바꾼다. 영혼 수확과 해골 수레바퀴를 쓴다.',
      deck: ['harvest', 'wheel', 'skeleton', 'skeleton', 'summoner', 'summoner', 'ghoul', 'ghoul', 'giant', 'bomb', 'gust', 'quake'],
    },
  };

  const DATA = { DEFAULT_CFG, CFG_LABELS, CARDS, HEROES };
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else root.CCDATA = DATA;
})(typeof window !== 'undefined' ? window : globalThis);
