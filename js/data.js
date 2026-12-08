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
    kingAtk: 3, kingHp: 20, kingRng: 1, // 모든 왕 기본값. 영웅별로 HEROES[id].king = { atk, hp, rng }로 덮어쓸 수 있다
    kingManualMove: 1,     // 왕은 '행동'으로만 1칸 이동
    autoMoveMax: 1,        // 턴 종료 자동 진군은 최대 이 칸 수(이동거리는 '행동'에 쓴다)
    placeRows: 1,          // 초기 배치는 양쪽 모두 뒤 이 줄 수
    chainMax: 3,           // 연쇄 개조 최대 강화 횟수
    freeActions: 1,        // 매 턴 처음 이만큼의 '행동'은 행동권 없이
    manualAtkBonus: 1,     // '행동'으로 한 공격은 공격력 +이 값
    upgradeAction: false,  // 행동권으로 하는 기본 강화(영웅 능력). 끄면 강화는 강화 카드로만
    upgradeHp: 2,          // 기본 강화: 공격력 +1, 최대 체력 +이 값
    shrinkStart: 10,       // 이 라운드가 끝날 때 첫 축소
    suddenStart: 13,      // 이 라운드부터 서든데스: 공격력 ×suddenAtkMult, 턴을 마칠 때마다 그 쪽 왕 피해
    suddenDmg: 1, suddenInc: 1, suddenAtkMult: 2,
    shrinkKingDmg: 5,      // 축소 칸에 남은 왕은 가까운 빈칸으로 밀려나며 이만큼 피해(0이면 즉사)
    shrinkMinRing: 2,      // 맵 축소는 중심에서 이 고리까지는 남긴다(2면 19칸)
    tokenCap: 5,           // 확정
    secondExtraDraw: 1,    // 후공은 시작 손패를 이만큼 더 받는다
    secondCoin: true,      // 후공은 멀리건 뒤 '동전'(0코, 이번 턴 행동권 +1, 1회용)을 받는다
    linkShareRange: 0,     // 링크봇 공유 강화가 닿는 거리(0이면 모든 로봇)
    linkbotFuture: false,  // 링크봇 강화가 나중에 내는 로봇에도 적용되는지
    masterUpCost: 1,       // 숙련된 강화! 비용(미정 → 1)
    treeCount: 8,          // 나무 수(짝수). 최전방 두 줄에 무작위 점대칭
    timer: true,
    secPerAp: 20,          // 확정: 기본 행동권 1개당 20초
  };

  const CFG_LABELS = {
    kingHp: ['왕 체력', 5, 40],
    kingAtk: ['왕 공격력', 0, 6],
    kingRng: ['왕 사거리', 1, 3],
    secondExtraDraw: ['후공 추가 시작 손패', 0, 3],
    autoMoveMax: ['자동 진군 칸 수', 0, 5],
    placeRows: ['초기 배치 줄 수', 1, 3],
    freeActions: ['매 턴 무료 행동 수', 0, 3],
    manualAtkBonus: ['행동 공격 보너스', 0, 3],
    upgradeHp: ['기본 강화 시 최대 체력 증가', 1, 4],
    apCap: ['보유 행동권 상한(투자 상한)', 3, 9],
    actionCost: ['행동 비용', 0, 3],
    upgradeCost: ['강화 비용', 0, 3],
    shrinkStart: ['맵 축소 시작 라운드', 2, 20],
    suddenStart: ['서든데스 시작 라운드', 2, 25],
    suddenDmg: ['서든데스 첫 피해', 1, 5],
    suddenAtkMult: ['서든데스 공격력 배수', 1, 3],
    shrinkKingDmg: ['축소에 밀린 왕 피해(0=즉사)', 0, 20],
    shrinkMinRing: ['축소 후 남길 고리(중심 기준)', 0, 4],
    tokenCap: ['토큰 상한', 1, 10],
    handStart: ['시작 손패', 1, 6],
    masterUpCost: ['숙련된 강화! 비용', 0, 3],
    secPerAp: ['행동권당 초', 5, 60],
    treeCount: ['나무 수 (짝수, 점대칭)', 0, 12, 2],
  };

  // abil 목록
  //  noAct: 이동·공격 안 함 / multi3: 사거리 안 적 셋까지 공격 / charge: 돌격
  //  mourn: 추모(아군 사망마다 공+1) / linkShare: 링크봇 / deathSkull: 유언 적 왕 뒤 꼬마 해골
  //  deathBomb: 유언 반경 2 적 1 피해 / banner: 인접 체스 연결 보너스 2배 / guard: 인접한 왕 대신 공격받음
  //  shield: 인접 아군 로봇 대신 피해 / cleave: 공격 시 인접 적 모두 / deathBoom: 유언 인접 모든 칸 2 피해
  //  deathScrap: 유언 무작위 아군 로봇에 공·체 / deathRat: 유언 죽인 적 공-1 / tomb: 인접 아군 사망 시 꼬마 해골
  //  jump: 기물을 뛰어넘어 이동 / deathTop: 유언 카드를 덱 맨 위로 / absorb: 처치한 적 공격력 흡수
  //  revive: 턴 종료 시 이번 턴에 죽은 아군 하나를 꼬마 해골로 / solid: 뛰어넘을 수 없음
  //  line12(카드 속성): 12시 일직선으로만 공격
  // 언데드 신규 카드는 해골 곡예사 버프 방침(체력 +1)을 따라 기획서 값보다 체력이 1 높다.
  const CARDS = {
    // ── 체스 ── 싼 기물을 이어 붙여 빠르게 전개하고, 퀸으로 마무리
    pawn:   { name: '통통 폰', short: '폰', race: 'chess', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, link: { atk: 1, hp: 1 }, deploy: 'pawnAp', text: '선언: 아군 체스 기물과 이어진 칸에 내면 행동권 +1. 연결 보너스: 공격력 +1, 체력 +1' },
    archer: { name: '쏙쏙 궁수', short: '궁', race: 'chess', type: 'unit', cost: 1, atk: 1, hp: 2, rng: 2, mv: 1, link: { atk: 1 }, text: '사거리 2. 연결 보너스: 공격력 +1' },
    knight: { name: '깡총 나이트', short: '나', race: 'chess', type: 'unit', cost: 1, atk: 2, hp: 2, rng: 1, mv: 2, link: { atk: 1 }, text: '연결 보너스: 공격력 +1' },
    wall:   { name: '단단 성벽', short: '벽', race: 'chess', type: 'unit', cost: 1, atk: 0, hp: 5, rng: 0, mv: 0, link: { hp: 1 }, abil: ['noAct'], text: '이동·공격하지 않는다. 연결 보너스: 체력 +1' },
    herald: { name: '슝슝 전령', short: '전', race: 'chess', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 2, link: { mv: 1 }, pick: 'ally', deploy: 'herald', text: '선언: 아군 기물 하나가 턴 종료 행동을 즉시 한 번 한다. 연결 보너스: 이동 +1' },
    bishop: { name: '삐딱 비숍', short: '비', race: 'chess', type: 'unit', cost: 1, atk: 2, hp: 4, rng: 1, mv: 2, link: { atk: 1 }, moveDirs: [1, 5], atkSectors: [1, 2, 4, 5], text: '2시·10시 방향으로만 이동하고, 사선 방향 적만 공격한다. 연결 보너스: 공격력 +1' },
    rook:   { name: '직진 룩', short: '룩', race: 'chess', type: 'unit', cost: 2, atk: 3, hp: 6, rng: 1, mv: 3, link: { hp: 1 }, straight: true, text: '12시 방향 직선으로만 이동한다. 막히면 멈춘다. 연결 보너스: 체력 +1' },
    banner: { name: '펄럭 기수', short: '기', race: 'chess', type: 'unit', cost: 1, atk: 1, hp: 4, rng: 1, mv: 1, abil: ['banner'], text: '인접한 체스 기물의 연결 보너스를 2배로 만든다' },
    trumpeter: { name: '뿌뿌 나팔수', short: '팔', race: 'chess', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, link: { hp: 1 }, pick: 'adjCell', deploy: 'pawnTok', text: '선언: 인접한 빈 칸에 통통 폰 1기(토큰)를 소환한다. 연결 보너스: 체력 +1' },
    guard:  { name: '철통 근위병', short: '근', race: 'chess', type: 'unit', cost: 1, atk: 2, hp: 5, rng: 1, mv: 1, link: { hp: 1 }, abil: ['guard'], text: '왕과 인접해 있으면 왕을 노린 공격을 대신 받는다. 연결 보너스: 체력 +1' },
    pawntok: { name: '통통 폰(토큰)', short: '폰', race: 'chess', type: 'unit', cost: 0, atk: 1, hp: 2, rng: 1, mv: 1, link: { hp: 1 }, token: true, nodeck: true, text: '뿌뿌 나팔수가 부른 토큰' },
    queen:  { name: '퀸', short: '퀸', race: 'chess', type: 'unit', cost: 3, atk: 4, hp: 8, rng: 1, mv: 2, link: { atk: 1 }, abil: ['army'], hero: true, of: 'chessking', text: '체스 킹 전용. 필드의 다른 아군 체스 기물 하나당 공격력 +1, 체력 +1. 연결 보너스: 공격력 +1' },
    castling: { name: '캐슬링', type: 'spell', cost: 1, target: 'ownChess', hero: true, of: 'chessking', text: '왕과 아군 체스 기물의 위치를 바꾼다' },

    // ── 로봇 ── 주문·강화로 버티며 덱을 돌리고, 강화가 쌓이면 강해진다
    linkbot:  { name: '링크봇', short: '링', race: 'robot', type: 'unit', cost: 1, atk: 1, hp: 4, rng: 1, mv: 1, abil: ['linkShare'], hero: true, of: 'engineer', text: '기술자 전용. 이 로봇이 강화될 때마다 이번 게임의 모든 로봇(나중에 낼 로봇 포함)이 같은 강화를 영구히 얻는다' },
    smashbot: { name: '와장창봇', short: '와', race: 'robot', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, abil: ['multi3'], text: '공격할 때 사거리 안의 적을 셋까지 공격한다' },
    laserbot: { name: '레이저봇', short: '레', race: 'robot', type: 'unit', cost: 1, atk: 2, hp: 2, rng: 1, mv: 1, text: '능력 없음' },
    vroombot: { name: '부릉봇', short: '부', race: 'robot', type: 'unit', cost: 2, atk: 3, hp: 6, rng: 1, mv: 2, abil: ['charge'], text: '돌격: 이번 턴에 이동한 칸 수만큼 공격력 +1' },
    spanner:  { name: '스패너봇', short: '스', race: 'robot', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, pick: 'adjRobot', deploy: 'spanner', text: '선언: 인접한 아군 로봇 하나를 골라 강화(공격력 +1·최대 체력 +1)하고 행동권 +1' },
    battery:  { name: '건전지봇', short: '건', race: 'robot', type: 'unit', cost: 1, atk: 1, hp: 2, rng: 1, mv: 1, deploy: 'apUp', abil: ['deathDraw'], text: '선언: 행동권 +1. 유언: 카드 1장을 뽑는다' },
    boombot:  { name: '쾅쾅봇', short: '쾅', race: 'robot', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 2, abil: ['deathBoom'], text: '유언: 인접한 모든 칸에 2 피해(아군 포함)' },
    magnet:   { name: '자석봇', short: '자', race: 'robot', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, pick: 'enemy3', deploy: 'magnet', text: '선언: 3칸 안의 적 기물(왕 제외) 하나를 1칸 끌어온다' },
    scrapbot: { name: '고철봇', short: '고', race: 'robot', type: 'unit', cost: 1, atk: 1, hp: 2, rng: 1, mv: 1, abil: ['deathScrap'], text: '유언: 무작위 아군 로봇 하나에 이 로봇의 공격력과 체력을 더해 준다' },
    shieldbot: { name: '방패봇', short: '방', race: 'robot', type: 'unit', cost: 2, atk: 2, hp: 7, rng: 1, mv: 1, abil: ['shield'], text: '인접한 아군 로봇이 받는 피해를 대신 받는다' },
    cannon:   { name: '대포봇', short: '대', race: 'robot', type: 'unit', cost: 2, atk: 3, hp: 5, rng: 2, mv: 0, text: '사거리 2. 이동하지 않는다' },
    spinbot:  { name: '빙글빙글봇', short: '빙', race: 'robot', type: 'unit', cost: 2, atk: 3, hp: 8, rng: 1, mv: 1, abil: ['cleave'], text: '공격할 때 인접한 적 모두에게 피해를 준다' },
    masterup: { name: '숙련된 강화!', type: 'spell', cost: 'cfg', target: 'none', hero: true, of: 'engineer', mastery: true, text: '기술자 전용. 이번 게임에서 강화할 때마다 무작위 수치(공격력·최대 체력·방향별 사거리) +1을 N회 더 적용한다. 다시 쓰면 새 N을 적용한다' },

    // ── 언데드 ── 토큰으로 길을 막고 피를 흘린 뒤, 죽은 만큼 커진 해골로 판을 잡는다
    skeleton: { name: '덜그럭 해골', short: '해', race: 'undead', type: 'unit', cost: 1, atk: 1, hp: 2, rng: 1, mv: 1, abil: ['deathSkull'], text: '유언: 적 왕 한 칸 뒤에 꼬마 해골을 소환한다' },
    summoner: { name: '숙련된 해골 소환사', short: '소', race: 'undead', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, mastery: true, deploy: 'summonN', text: '선언: 인접한 칸에 꼬마 해골을 N마리 소환한다' },
    ghoul:    { name: '꼬르륵 구울', short: '구', race: 'undead', type: 'unit', cost: 2, atk: 2, hp: 6, rng: 1, mv: 1, abil: ['mourn'], text: '추모: 아군이 죽을 때마다 공격력 +1' },
    bomb:     { name: '폭폭 해골폭탄', short: '폭', race: 'undead', type: 'unit', cost: 1, atk: 1, hp: 2, rng: 1, mv: 1, abil: ['deathBomb'], text: '유언: 반경 2칸 안의 적 모두에게 1 피해' },
    minisk:   { name: '꼬마 해골', short: '꼬', race: 'undead', type: 'unit', cost: 0, atk: 1, hp: 1, rng: 1, mv: 1, token: true, nodeck: true, text: '토큰. 덱에 들어가지 않는다' },
    giant:    { name: '왕뼈 거인', short: '거', race: 'undead', type: 'unit', cost: 3, atk: 1, hp: 4, rng: 1, mv: 1, abil: ['giant'], text: '이번 게임에서 죽은 아군(토큰 포함) 하나당 공격력 +1, 체력 +1' },
    bonearcher: { name: '덜그럭 궁수', short: '활', race: 'undead', type: 'unit', cost: 1, atk: 1, hp: 2, rng: 2, mv: 1, abil: ['deathSkull'], text: '사거리 2. 유언: 적 왕 한 칸 뒤에 꼬마 해골을 소환한다' },
    tomb:     { name: '으스스 무덤', short: '묘', race: 'undead', type: 'unit', cost: 1, atk: 0, hp: 4, rng: 0, mv: 0, abil: ['noAct', 'tomb'], text: '이동·공격하지 않는다. 인접한 아군이 죽을 때마다 옆에 꼬마 해골을 소환한다' },
    rat:      { name: '콜록 쥐', short: '쥐', race: 'undead', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, abil: ['deathRat', 'deathAp'], text: '유언: 자신을 죽인 적 기물의 공격력 -1, 내 다음 턴 행동권 +1' },
    digger:   { name: '삽질 묘지기', short: '삽', race: 'undead', type: 'unit', cost: 2, atk: 1, hp: 6, rng: 1, mv: 1, deploy: 'digger', text: '선언: 이번 게임에서 죽은 아군 수만큼 공격력 +1' },
    ghost:    { name: '스르륵 유령', short: '령', race: 'undead', type: 'unit', cost: 2, atk: 4, hp: 3, rng: 1, mv: 2, abil: ['jump', 'deathTop'], text: '기물을 뛰어넘어 이동한다. 유언: 이 카드를 덱 맨 위로 돌려놓는다' },
    vampire:  { name: '쪽쪽 뱀파이어', short: '뱀', race: 'undead', type: 'unit', cost: 2, atk: 2, hp: 5, rng: 1, mv: 1, abil: ['absorb'], text: '흡수: 적을 처치하면 그 기물의 공격력을 얻는다' },
    bonemage: { name: '뼈다귀 마법사', short: '마', race: 'undead', type: 'unit', cost: 2, atk: 1, hp: 5, rng: 1, mv: 1, abil: ['revive'], text: '턴 종료 시 이번 턴에 죽은 아군 하나를 그 자리에 꼬마 해골로 되살린다' },
    harvest:  { name: '영혼 수확', type: 'spell', cost: 1, target: 'ownNonKing', hero: true, of: 'acrobat', text: '아군 기물 하나를 파괴하고 왕의 공격력·체력·사거리 +1, 카드 1장을 뽑고 행동권 +1' },
    wheel:    { name: '해골 수레바퀴', type: 'spell', cost: 2, target: 'dir', hero: true, of: 'acrobat', text: '죽은 아군 언데드 수만큼의 피해로 왕에게서 일직선으로 굴린다. 적에게 닿을 때마다 준 피해만큼 줄어든다' },

    // ── 범용 주문 ──
    gust:  { name: '휘잉 돌풍!', type: 'spell', cost: 1, target: 'enemyUnitDir', text: '적 기물(왕 제외)을 원하는 방향으로 3칸 민다. 막히면 멈춘다' },
    bone:  { name: '살 주고 뼈 치기!', type: 'spell', cost: 1, target: 'anyPieceExhaust', dmg: 4, text: '기물 하나에 4 피해. 이 카드와 내 손패 한 장을 소멸시킨다' },
    quake: { name: '와르르 지진!', type: 'spell', cost: 1, target: 'none', dmg: 1, text: '왕을 제외한 모든 기물(아군 포함)에게 1 피해' },
    fireball: { name: '숙련된 파이어볼!', type: 'spell', cost: 1, target: 'anyCell', mastery: true, dmg: 1, text: '고른 칸 중심 반경 N-1칸(N=1이면 1칸, 2면 7칸)의 모든 적에게 1 피해' },
    whirl: { name: '빙글 회오리!', type: 'spell', cost: 2, target: 'anyCell', dmg: 3, text: '고른 칸과 인접한 6칸의 적에게 3 피해' },
    sweep: { name: '싹쓸이 청소!', type: 'spell', cost: 1, target: 'none', dmg: 2, text: '적 토큰 모두에게 2 피해' },
    rally: { name: '전열 정비!', type: 'spell', cost: 1, target: 'none', text: '카드 1장을 뽑는다. 이번 턴에 기물을 냈다면 행동권 +1' },

    // ── 중립 (모든 영웅) ──
    spearman: { name: '죽창맨', short: '창', race: 'neutral', type: 'unit', cost: 1, atk: 4, hp: 2, rng: 2, mv: 1, line12: true, text: '12시 방향 일직선 두 칸만 공격한다' },
    squire:   { name: '견습 기사', short: '견', race: 'neutral', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, abil: ['upTwice'], text: '강화를 받으면 같은 강화를 한 번 더 받는다' },
    smith:    { name: '떠돌이 대장장이', short: '장', race: 'neutral', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, abil: ['upDraw'], text: '아군을 강화할 때마다 카드 1장을 뽑는다(턴당 1번)' },
    golem:    { name: '강철 골렘', short: '골', race: 'neutral', type: 'unit', cost: 2, atk: 2, hp: 5, rng: 1, mv: 1, abil: ['upHeavy'], text: '강화를 받을 때마다 공격력 +1, 최대 체력 +1을 더 받는다' },
    // 강화 주문(중립): 아군 기물을 영구히 키운다. 모두 '강화'로 쳐서 링크봇 공유·숙련 보너스·견습 기사 등이 함께 터진다
    emergency: { name: '긴급 개조!', type: 'spell', cost: 0, target: 'ownNonKing', up: { atk: 1, hp: 1 }, exhaust: true, text: '왕이 아닌 아군 기물 하나를 1회 강화(공격력 +1, 최대 체력 +1)한다. 사용 후 소멸' },
    boost:    { name: '강화!', type: 'spell', cost: 1, target: 'ownNonKing', up: { atk: 1, hp: 1 }, upTimes: 2, text: '왕이 아닌 아군 기물 하나를 2회 강화(회당 공격력 +1, 최대 체력 +1)한다' },
    mass:     { name: '일제 강화!', type: 'spell', cost: 2, target: 'none', up: { atk: 1, hp: 1 }, upCount: 3, text: '왕이 아닌 아군 기물 무작위 셋(겹치지 않게)을 1회씩 강화(공격력 +1, 최대 체력 +1)한다' },
    // 중립 추가분(신규)
    cart:     { name: '보급 수레', short: '수', race: 'neutral', type: 'unit', cost: 1, atk: 0, hp: 3, rng: 0, mv: 1, deploy: 'draw1', text: '선언: 카드 1장을 뽑는다(초기 배치로 내면 발동하지 않음)' },
    warden:   { name: '길목 경비병', short: '길', race: 'neutral', type: 'unit', cost: 1, atk: 1, hp: 4, rng: 1, mv: 1, pick: 'enemy2', deploy: 'block', text: '선언: 2칸 안의 적 일반 기물 하나를 골라 다음 자동 이동을 막는다. 공격은 한다' },
    tower:    { name: '망루 궁수', short: '망', race: 'neutral', type: 'unit', cost: 2, atk: 2, hp: 3, rng: 2, mv: 0, text: '이동하지 않는다. 사거리 2' },
    merc:     { name: '돌격 용병', short: '돌', race: 'neutral', type: 'unit', cost: 2, atk: 3, hp: 3, rng: 1, mv: 2, text: '능력 없음. 빠르게 전선에 닿지만 오래 버티기 어렵다' },
    converter: { name: '동력 변환기', short: '변', race: 'neutral', type: 'unit', cost: 3, atk: 2, hp: 5, rng: 1, mv: 0, abil: ['upAp'], text: '이동하지 않는다. 강화를 받을 때마다 행동권 +1(내 턴에 최대 2번)' },
    supply:   { name: '보급 요청!', type: 'spell', cost: 0, target: 'none', text: '카드 1장을 뽑는다' },
    halt:     { name: '잠깐 멈춰!', type: 'spell', cost: 0, target: 'enemyNonKing', text: '왕이 아닌 적 기물 하나의 다음 자동 이동을 막는다(공격은 한다)' },
    again:    { name: '다시 한 번!', type: 'spell', cost: 1, target: 'none', text: '버린 덱에서 가장 최근에 쓴 카드(이 카드 제외) 1장을 손으로 가져온다' },
    recover:  { name: '마력 회수!', type: 'spell', cost: 0, target: 'none', text: '이번 턴에 내 주문으로 적에게 피해를 줬다면 행동권 +1. 조건을 못 채워도 쓸 수 있다' },
    save:     { name: '아껴 두기!', type: 'spell', cost: 0, target: 'none', text: '남은 행동권을 모두 넘긴다. 다음 턴 넘긴 만큼 +1 더 받는다(보유 상한 5)' },
    mercshield: { name: '떠돌이 방패병', short: '패', race: 'neutral', type: 'unit', cost: 1, atk: 1, hp: 5, rng: 1, mv: 1, abil: ['guard'], text: '왕과 인접해 있으면 왕을 노린 공격을 대신 받는다' },
    scout:    { name: '날쌘 척후병', short: '척', race: 'neutral', type: 'unit', cost: 1, atk: 2, hp: 3, rng: 1, mv: 2, abil: ['charge'], text: '돌격: 이번 턴에 이동한 칸 수만큼 공격력 +1' },
    medic:    { name: '돌팔이 의사', short: '의', race: 'neutral', type: 'unit', cost: 1, atk: 1, hp: 3, rng: 1, mv: 1, deploy: 'heal2', text: '선언: 인접한 아군 모두 체력 2 회복' },
    wallup:   { name: '벽 세우기!', type: 'spell', cost: 1, target: 'cells2', text: '이어진 빈 칸 두 곳에 이동·공격하지 않는 체력 5 벽(토큰)을 세운다. 벽은 뛰어넘을 수 없다' },
    spike:    { name: '가시 함정!', type: 'spell', cost: 1, target: 'emptyCell', dmg: 4, text: '빈 칸 하나에 함정을 숨긴다. 적 기물이 밟으면 4 피해(한 번)' },
    recruit:  { name: '모병!', type: 'spell', cost: 1, target: 'none', text: '카드 2장을 뽑는다' },
    warband:  { name: '용병단 함성!', type: 'spell', cost: 1, target: 'none', hero: true, of: 'wanderer', text: '떠돌이 대장 전용. 왕을 뺀 모든 아군 기물 공격력 +1, 최대 체력 +1(영구)' },
    coin:     { name: '동전', type: 'spell', cost: 0, target: 'none', nodeck: true, text: '후공 보상. 이번 턴 행동권 +1(보유 상한과 별개). 쓰면 사라진다' },
    walltok:  { name: '벽(토큰)', short: '벽', race: 'neutral', type: 'unit', cost: 0, atk: 0, hp: 5, rng: 0, mv: 0, token: true, nodeck: true, abil: ['noAct', 'solid'], text: '벽 세우기!로 세운 토큰. 이동·공격하지 않고, 뛰어넘을 수 없다' },

    // 왕(영웅 기물)
    king: { name: '왕', short: '왕', type: 'unit', cost: 0, atk: 3, hp: 20, rng: 1, mv: 0, nodeck: true, text: '체력이 0이 되면 패배. \'행동\'으로만 1칸 이동' },
  };

  const HEROES = {
    chessking: {
      name: '체스 킹', race: 'chess', color: '#3b6fd8',
      kingLink: { atk: 1, hp: 1 },
      desc: '싼 체스 기물을 이어 붙여 빠르게 전개하고, 퀸으로 마무리한다. 이어진 체스 기물 하나당 왕이 공격력 +1, 체력 +1.',
      deck: ['trumpeter',  'pawn',  'pawn',  'again',  'boost',  'sweep',  'guard',  'guard',  'squire',  'whirl',  'trumpeter',  'rally',  'castling',  'save'],
    },
    engineer: {
      name: '기술자', race: 'robot', kingRace: null, power: 'chain', color: '#d8902b',
      desc: '주문과 강화로 초반을 버티며 덱을 돌린다. 링크봇을 강화하면 모든 로봇(나중 로봇 포함)이 함께 강해지고, 숙련된 강화!가 쌓일수록 강화 한 번의 값이 커진다.',
      deck: ['rally',  'supply',  'boombot',  'masterup',  'again',  'save',  'smashbot',  'squire',  'battery',  'spanner',  'fireball',  'recover',  'linkbot',  'spanner'],
    },
    acrobat: {
      name: '해골 곡예사', race: 'undead', color: '#8a52c9',
      desc: '꼬마 해골로 길을 막고 피를 흘린 뒤, 죽은 아군만큼 커진 왕뼈 거인과 수레바퀴로 판을 잡는다.',
      deck: ['smith',  'save',  'summoner',  'bonemage',  'tomb',  'quake',  'cart',  'giant',  'spearman',  'skeleton',  'skeleton',  'medic',  'tomb',  'wheel'],
    },
    wanderer: {
      name: '떠돌이 대장', race: 'neutral', color: '#4f9a6a', anyRace: true, drawBonus: 1, king: { hp: 22 },
      desc: '종족을 가리지 않는다. 모든 종족의 일반 카드를 1장씩 섞어 쓰고(영웅 전용 제외), 매 턴 카드를 1장 더 뽑는다. 왕 체력 22.',
      deck: ['save',  'archer',  'trumpeter',  'sweep',  'emergency',  'summoner',  'again',  'rat',  'battery',  'bonearcher',  'warband',  'recover',  'boost',  'knight'],
    },
  };

  // 왕은 고정 슬롯이며, 저장·전송하는 목록에는 뽑기 카드만 담는다.
  const DECK_RULES = {
    size: 15, spellMax: 1, unitMax: 2, heroMax: 1,
    get drawSize() { return this.size - 1; },
  };
  function deckLimit(id, heroId) {
    const card = CARDS[id];
    if (heroId && HEROES[heroId] && HEROES[heroId].anyRace) return 1;
    const typeLimit = card.type === 'spell' ? DECK_RULES.spellMax : DECK_RULES.unitMax;
    return card.hero ? Math.min(typeLimit, DECK_RULES.heroMax) : typeLimit;
  }
  // 영웅의 카드 풀: 같은 종족 기물 + 그 영웅 전용 카드 + 범용 주문
  function poolFor(heroId) {
    const h = HEROES[heroId];
    return Object.keys(CARDS).filter(id => {
      const c = CARDS[id];
      if (c.nodeck) return false;
      if (c.hero) return c.of === heroId;
      if (h.anyRace) return true;
      return c.type === 'spell' || c.race === h.race || c.race === 'neutral';
    });
  }
  function validateDeck(heroId, list) {
    if (!HEROES[heroId]) return '알 수 없는 영웅';
    if (!Array.isArray(list)) return '덱이 없습니다';
    if (list.length !== DECK_RULES.drawSize) return `덱은 ${DECK_RULES.size}장이어야 합니다 (왕 포함, 지금 ${list.length + 1}장)`;
    const pool = new Set(poolFor(heroId)), cnt = {};
    for (const id of list) {
      if (!pool.has(id)) return `${CARDS[id] ? CARDS[id].name : id}은(는) 이 영웅이 쓸 수 없습니다`;
      cnt[id] = (cnt[id] || 0) + 1;
      const max = deckLimit(id, heroId);
      if (cnt[id] > max) return `${CARDS[id].name}은(는) ${max}장까지 넣을 수 있습니다`;
    }
    return null;
  }

  const DATA = { DEFAULT_CFG, CFG_LABELS, CARDS, HEROES, DECK_RULES, poolFor, deckLimit, validateDeck };
  if (typeof module !== 'undefined' && module.exports) module.exports = DATA;
  else root.CCDATA = DATA;
})(typeof window !== 'undefined' ? window : globalThis);
