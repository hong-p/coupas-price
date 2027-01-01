# coupas-price
`@baby_n_me_23` 추천템 모음(번호형 링크 허브) 및 쿠팡 로켓배송·프레시 가격 추적 대시보드

## 경로 안내
- `/` 및 `/pick`: 모바일 우선 번호형 추천템 링크 허브 (`추천템 모음`)
- `/prices`: 기존 쿠팡 최저가 가격 추적 대시보드
- 하위 호환 쿼리(`/?filter=lowest`, `/?cat=...&filter=lowest`, `/?item=...`, `/?product=...`, `/?sort=...`, `/?view=prices`): 기존 최저가 가격 추적 대시보드 그대로 렌더링

## 데이터 & 마이그레이션
- Supabase 마이그레이션: `supabase/migrations/add_profile_picks.sql` (`profile_picks`, `profile_pick_clicks` 테이블 및 RLS 정책)
- 로컬 기본 폴백 데이터: `picks.json` (`[]`)
