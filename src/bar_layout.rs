//! 常驻组件按实际占位排布，并在开关变化时连续补位。
use crate::anim::{smoothstep, Spring};

pub(crate) const CLOCK: usize = 0;
pub(crate) const BATTERY: usize = 1;
pub(crate) const QUOTA: usize = 2;
/// 可独立排列的天气徽标。
pub(crate) const WEATHER: usize = 5;
pub(crate) fn quota_slot(position:usize)->usize {
    if position<3 {QUOTA+position} else {CORE_SLOTS+position-3}
}
pub(crate) const MUSIC: usize = 6;
pub(crate) const FOCUS: usize = 7;
pub(crate) const BELL: usize = 8;
pub(crate) const PET: usize = 9;
/// 第三方待办提醒：超时未确认后出现在常驻栏。额度溢出槽从 CORE_SLOTS 起算，避免与本槽冲突。
pub(crate) const REMOTE_TODO: usize = 10;
/// 常驻 CPU、内存。待办仍是 10。
pub(crate) const CPU: usize = 11;
pub(crate) const MEM: usize = 12;
/// 会话标记：有需要看的会话时才出现。
pub(crate) const SESSION: usize = 13;
/// 下班倒计时。额度溢出从 CORE_SLOTS 起，不占用本槽。
pub(crate) const OFFWORK: usize = 14;
const CORE_SLOTS: usize = 15;
/// 天气徽标的基础槽宽；温度文字更长时由 `widen` 补足。
pub(crate) const WEATHER_WIDTH: f32 = 38.0;
pub(crate) const REMOTE_TODO_WIDTH: f32 = 22.0;
pub(crate) const METER_WIDTH: f32 = 58.0;
pub(crate) const OFFWORK_WIDTH: f32 = 72.0;
const WIDTHS: [f32; 15] = [44.0,20.0,27.0,27.0,27.0,WEATHER_WIDTH,14.0,crate::focus_bar::WIDTH,20.0,32.0,REMOTE_TODO_WIDTH,METER_WIDTH,METER_WIDTH,REMOTE_TODO_WIDTH,OFFWORK_WIDTH];

pub(crate) const DEFAULT_ORDER: [usize;12]=[BATTERY,PET,CLOCK,WEATHER,OFFWORK,QUOTA,MUSIC,FOCUS,REMOTE_TODO,CPU,MEM,SESSION];
pub(crate) fn valid_order(order:&[usize])->bool {
    order.len()==DEFAULT_ORDER.len() && DEFAULT_ORDER.iter().all(|slot|order.iter().filter(|value|*value==slot).count()==1)
}

pub(crate) fn animations_enabled()->bool {
    #[cfg(windows)] {
        static ENABLED:std::sync::OnceLock<bool>=std::sync::OnceLock::new();
        *ENABLED.get_or_init(||{
            use windows::Win32::{Foundation::BOOL,UI::WindowsAndMessaging::*};
            let mut enabled=BOOL(1);
            unsafe {let _=SystemParametersInfoW(SPI_GETCLIENTAREAANIMATION,0,Some((&mut enabled as *mut BOOL).cast()),SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0));}
            enabled.as_bool()
        })
    }
    #[cfg(not(windows))] {true}
}

#[derive(Clone, Debug)]
pub(crate) struct Layout {
    pub width: f32,
    pub x: Vec<Option<f32>>,
    pub widths:Vec<f32>,
    quotas:usize,
}

impl Layout {
    pub fn new(battery:bool,quotas:usize,music:bool,focus:bool,bell:bool,pet:bool,weather:bool,todo_nudge:bool,cpu:bool,mem:bool,session:bool,offwork:bool)->Self {
        fn place(cursor:&mut f32,width:f32)->f32 {let x=*cursor+width/2.0;*cursor+=width+12.0;x}
        let mut widths=WIDTHS.to_vec(); widths.resize(CORE_SLOTS+quotas.saturating_sub(3),27.0);
        let mut x=vec![None;widths.len()];let mut cursor=16.0;
        let count=quotas;
        let order=if battery {[BATTERY,CLOCK,QUOTA]}else{[QUOTA,CLOCK,BATTERY]};
        for slot in order {
            match slot {
                BATTERY if battery=>x[slot]=Some(place(&mut cursor,WIDTHS[slot])),
                CLOCK=>{
                    if pet {x[PET]=Some(place(&mut cursor,WIDTHS[PET]));}
                    x[slot]=Some(place(&mut cursor,WIDTHS[slot]));
                    if weather {x[WEATHER]=Some(place(&mut cursor,WIDTHS[WEATHER]));}
                    if offwork {x[OFFWORK]=Some(place(&mut cursor,WIDTHS[OFFWORK]));}
                },
                QUOTA if count>0=>{
                    let width=count as f32*27.0+(count-1) as f32*7.0;
                    let left=place(&mut cursor,width)-width/2.0;
                    for i in 0..count {x[quota_slot(i)]=Some(left+13.5+i as f32*34.0);}
                },
                _=>{},
            }
        }
        for (slot,on) in [(MUSIC,music&&!bell),(FOCUS,focus),(BELL,bell)] {
            if on {x[slot]=Some(place(&mut cursor,WIDTHS[slot]));}
        }
        if todo_nudge {x[REMOTE_TODO]=Some(place(&mut cursor,WIDTHS[REMOTE_TODO]));}
        if cpu {x[CPU]=Some(place(&mut cursor,WIDTHS[CPU]));}
        if mem {x[MEM]=Some(place(&mut cursor,WIDTHS[MEM]));}
        if session {x[SESSION]=Some(place(&mut cursor,WIDTHS[SESSION]));}
        let width=cursor-12.0+16.0;
        for value in x.iter_mut().flatten() {*value-=width/2.0;}
        Self {width:width.max(96.0),x,widths,quotas}
    }
    pub fn quota_slots(&self)->impl Iterator<Item=usize> { (0..self.quotas).map(quota_slot) }
    /// 把某个槽加宽 extra：其余槽对称让位并记入总宽。点数文字、时段时钟、天气温度共用。
    pub fn widen(&mut self,slot:usize,extra:f32){
        if extra<=0.0 {return;}
        let Some(center)=self.x.get(slot).copied().flatten() else {return;};
        for (i,x) in self.x.iter_mut().enumerate(){if i!=slot{if let Some(x)=x{*x+=if *x<center{-extra/2.0}else{extra/2.0};}}}
        self.widths[slot]+=extra;self.width+=extra;
    }
    pub fn balance_tail(&mut self,position:usize,extra:f32){self.widen(quota_slot(position),extra);}
    pub fn widen_clock(&mut self, extra:f32) {self.widen(CLOCK,extra);}
    /// 在某个槽右侧空出 extra，两侧对称让开并记入总宽，保持左右留白一致。
    pub fn insert_after(&mut self, slot: usize, extra: f32) {
        if extra <= 0.0 { return; }
        let Some(center) = self.x.get(slot).copied().flatten() else { return; };
        for x in self.x.iter_mut().flatten() {
            *x += if *x > center { extra / 2.0 } else { -extra / 2.0 };
        }
        self.width += extra;
    }
    pub fn hide_slot(&mut self, slot: usize) {
        let Some(center)=self.x.get(slot).copied().flatten() else {return;};
        let removed=self.widths.get(slot).copied().unwrap_or(0.0)+12.0;
        self.x[slot]=None;
        self.width=(self.width-removed).max(96.0);
        for x in self.x.iter_mut().flatten() {*x+=if *x<center {removed/2.0}else{-removed/2.0};}
    }
    pub fn hide_clock(&mut self) { self.hide_slot(CLOCK); }
    /// 把总宽收进 cap。先收起体积大、可有可无的项，时钟和下班倒计时留着。
    pub fn fit_within(&mut self, cap: f32) {
        const DROP:[usize;8]=[MEM,CPU,SESSION,REMOTE_TODO,FOCUS,MUSIC,BATTERY,WEATHER];
        let mut guard=0;
        while self.width>cap+0.5 && guard<24 {
            guard+=1;
            if let Some(slot)=DROP.into_iter().find(|slot| self.x.get(*slot).copied().flatten().is_some()) {
                self.hide_slot(slot);
                continue;
            }
            let slots:Vec<_>=self.quota_slots().collect();
            let quota=slots.into_iter().rev().find(|slot| self.x.get(*slot).copied().flatten().is_some());
            if let Some(slot)=quota { self.hide_slot(slot); continue; }
            break;
        }
    }
    pub fn reorder(&mut self,order:&[usize]) {
        if !valid_order(order){return;}
        let original=self.x.clone();let mut cursor=-self.width/2.0+16.0;
        for slot in order.iter().copied().chain(std::iter::once(BELL)) {
            let slots:Vec<usize>=if slot==QUOTA{self.quota_slots().collect()}else{vec![slot]};
            let left=slots.iter().filter_map(|&i|original[i].map(|x|x-self.widths[i]/2.0)).fold(f32::INFINITY,f32::min);
            let right=slots.iter().filter_map(|&i|original[i].map(|x|x+self.widths[i]/2.0)).fold(f32::NEG_INFINITY,f32::max);
            if !left.is_finite(){continue;}
            for i in slots {if let Some(x)=original[i]{self.x[i]=Some(cursor+x-left);}}
            cursor+=right-left+12.0;
        }
    }
    /// 圆环换边经过时钟时，暂时淡出时钟，避免移动中相互遮挡。
    pub fn clearance(&self,slot:usize)->f32 {
        let Some(x)=self.x[slot] else{return 0.0;};
        let distance=self.quota_slots().filter_map(|i|self.x[i].map(|other|(other-x).abs()-(self.widths[i]-27.0)/2.0)).fold(f32::INFINITY,f32::min);
        let quota=if slot==CLOCK {smoothstep(34.0,44.0,distance)}else{smoothstep(22.0,34.0,distance)};
        quota*self.pet_clearance(slot)
    }
    pub fn pet_clearance(&self,slot:usize)->f32 {
        match (self.x[slot],self.x[PET]) {
            (Some(x),Some(pet))=>smoothstep(self.widths[slot]/2.0+14.0,self.widths[slot]/2.0+24.0,(x-pet).abs()),
            _=>1.0,
        }
    }
}

pub(crate) struct Motion {
    pub target: Layout,
    positions: Vec<Spring>,
    initialized: bool,
}
impl Default for Motion {
    fn default()->Self {Self {target:Layout::new(false,0,false,false,false,false,false,false,false,false,false,false),positions:vec![Spring::new(0.0,360.0,0.76);15],initialized:false}}
}
impl Motion {
    pub fn step(&mut self,target:Layout,dt:f32,animate:bool) {
        self.positions.resize(target.x.len(),Spring::new(0.0,360.0,0.76));
        for (i,x) in target.x.iter().enumerate() {
            if let Some(x)=x {
                let spring=&mut self.positions[i];spring.target=*x;
                if !self.initialized || self.target.x.get(i).copied().flatten().is_none() || !animate {spring.snap(*x);}else{spring.step(dt);}
            }
        }
        self.target=target;self.initialized=true;
    }
    pub fn current(&self)->Layout {
        let mut layout=self.target.clone();
        for (i,x) in layout.x.iter_mut().enumerate() {if x.is_some(){*x=Some(self.positions[i].pos);}}
        layout
    }
    pub fn position(&self,slot:usize)->f32 {self.positions[slot].pos}
    pub fn settled(&self)->bool {self.target.x.iter().enumerate().all(|(i,x)|x.is_none()||self.positions[i].settled(100.0))}
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hidden_clock_closes_its_gap_in_custom_orders(){
        for reverse in [false,true] {for count in [0,5] {
            let mut order=DEFAULT_ORDER.to_vec();if reverse {order.reverse();}
            let mut layout=Layout::new(true,count,true,true,false,true,true,false,false,false,false,false);
            layout.reorder(&order);layout.widen_clock(64.0);
            let width=layout.width;let removed=layout.widths[CLOCK]+12.0;
            layout.hide_clock();assert!(layout.x[CLOCK].is_none());
            assert_eq!(layout.width,(width-removed).max(96.0));
            let mut boxes:Vec<_>=layout.x.iter().enumerate().filter_map(|(i,x)|x.map(|x|(x-layout.widths[i]/2.0,x+layout.widths[i]/2.0))).collect();
            boxes.sort_by(|a,b|a.0.total_cmp(&b.0));
            assert!(boxes.windows(2).all(|p|p[1].0-p[0].1>=6.9),"关闭时间后相邻组件不应重叠");
            let after=layout.x.clone();layout.hide_clock();assert_eq!(layout.x,after);
        }}
        let mut empty=Layout::new(false,0,false,false,false,false,false,false,false,false,false,false);
        empty.hide_clock();assert_eq!(empty.width,96.0);assert!(empty.x.iter().all(Option::is_none));
    }
    #[test]
    fn weather_can_be_reordered_independently_of_the_clock(){
        let order=[WEATHER,FOCUS,MUSIC,QUOTA,CLOCK,PET,BATTERY,REMOTE_TODO,CPU,MEM,SESSION,OFFWORK];
        assert!(valid_order(&order),"天气应有独立的排列位置");
        for quotas in 0..=5 {for enabled in [false,true] {
            let mut layout=Layout::new(true,quotas,true,true,false,true,enabled,false,false,false,false,false);
            layout.reorder(&order);layout.widen(WEATHER,18.0);layout.widen_clock(40.0);
            let positions:Vec<_>=order.iter().filter_map(|slot|layout.x[*slot]).collect();
            assert!(positions.windows(2).all(|pair|pair[0]<pair[1]));
            let boxes:Vec<_>=order.iter().flat_map(|&slot|if slot==QUOTA{layout.quota_slots().collect()}else{vec![slot]}).filter_map(|slot|layout.x[slot].map(|x|(x-layout.widths[slot]/2.0,x+layout.widths[slot]/2.0))).collect();
            assert!(boxes.windows(2).all(|pair|pair[1].0-pair[0].1>=6.9),"排序和加宽后组件不能重叠");
        }}
    }
    #[test] fn deepseek_balance_follows_more_and_never_overlaps(){
        for order in [DEFAULT_ORDER,[FOCUS,MUSIC,QUOTA,CLOCK,WEATHER,PET,BATTERY,REMOTE_TODO,CPU,MEM,SESSION,OFFWORK]] {for quotas in 1..=6 {for battery in [false,true]{
            let mut layout=Layout::new(battery,quotas,true,true,false,true,false,false,false,false,false,false);layout.reorder(&order);layout.balance_tail(quotas-1,76.0);layout.widen_clock(40.0);
            let mut boxes:Vec<_>=layout.x.iter().enumerate().filter_map(|(i,x)|x.map(|x|{let width=layout.widths[i];(x-width/2.0,x+width/2.0)})).collect();boxes.sort_by(|a,b|a.0.total_cmp(&b.0));
            assert!(boxes.windows(2).all(|p|p[1].0-p[0].1>=6.9));assert!(boxes.last().unwrap().1<=layout.width/2.0-15.9);
            assert!(layout.width<crate::app::WIN_W);
        }}}
    }
    #[test]
    fn clock_12h_keeps_components_separate_in_custom_orders(){
        for order in [DEFAULT_ORDER,[FOCUS,MUSIC,QUOTA,CLOCK,WEATHER,PET,BATTERY,REMOTE_TODO,CPU,MEM,SESSION,OFFWORK]] {
            for quotas in 0..=5 {
                let mut layout=Layout::new(true,quotas,true,true,false,true,false,false,false,false,false,false);
                layout.reorder(&order);layout.widen_clock(40.0);
                let mut boxes:Vec<_>=layout.x.iter().enumerate().filter_map(|(i,x)|x.map(|x|{
                    let width=layout.widths[i];
                    (x-width/2.0,x+width/2.0)
                })).collect();
                boxes.sort_by(|a,b|a.0.total_cmp(&b.0));
                assert!(boxes.windows(2).all(|p|p[1].0-p[0].1>=6.9));
                assert!(boxes.first().unwrap().0>=-layout.width/2.0+15.9);
                assert!(boxes.last().unwrap().1<=layout.width/2.0-15.9);
            }
        }
    }
    #[test]
    fn custom_order_preserves_groups_and_hidden_positions(){
        assert!(!valid_order(&[0,0,2,6,7,9]));
        assert!(!valid_order(&[0,1,2]));
        let order=[FOCUS,MUSIC,QUOTA,CLOCK,WEATHER,PET,BATTERY,REMOTE_TODO,CPU,MEM,SESSION,OFFWORK];
        for battery in [false,true]{for count in 0..=5 {
            let mut layout=Layout::new(battery,count,true,true,false,true,false,false,false,false,false,false);
            let width=layout.width;layout.reorder(&order);
            assert_eq!(layout.width,width);
            let positions:Vec<_>=order.iter().filter_map(|i|layout.x[*i]).collect();
            assert!(positions.windows(2).all(|p|p[0]<p[1]));
            if count>1 {assert_eq!(layout.x[QUOTA+1].unwrap()-layout.x[QUOTA].unwrap(),34.0);}
            let mut boxes:Vec<_>=layout.x.iter().enumerate().filter_map(|(i,x)|x.map(|x|(x-layout.widths[i]/2.0,x+layout.widths[i]/2.0))).collect();
            boxes.sort_by(|a,b|a.0.total_cmp(&b.0));
            assert!(boxes.windows(2).all(|p|p[1].0-p[0].1>=6.9));
        }}
    }
    #[test]
    fn every_component_combination_fits_without_overlaps(){
        for quotas in 0..=8 {for battery in [false,true] {for music in [false,true] {for focus in [false,true] {for bell in [false,true] {for pet in [false,true] {for weather in [false,true] {for todo in [false,true] {
            let layout=Layout::new(battery,quotas,music,focus,bell,pet,weather,todo,false,false,false,false);
            let mut boxes:Vec<_>=layout.x.iter().enumerate().filter_map(|(i,x)|x.map(|x|(x-layout.widths[i]/2.0,x+layout.widths[i]/2.0))).collect();
            boxes.sort_by(|a,b|a.0.total_cmp(&b.0));
            assert_eq!(layout.quota_slots().count(),quotas);
            assert!(boxes.first().unwrap().0>=-layout.width/2.0+15.9);
            assert!(boxes.last().unwrap().1<=layout.width/2.0-15.9);
            assert!(boxes.windows(2).all(|pair|pair[1].0-pair[0].1>=6.9),"组件不能挤在一起：{layout:?}");
            assert_eq!(layout.clearance(CLOCK),1.0);
        }}}}}}}}
    }
    #[test]
    fn weather_defaults_after_the_clock_and_preserves_custom_spacing(){
        for order in [DEFAULT_ORDER,[FOCUS,MUSIC,QUOTA,CLOCK,WEATHER,PET,BATTERY,REMOTE_TODO,CPU,MEM,SESSION,OFFWORK],[QUOTA,MUSIC,CLOCK,WEATHER,PET,FOCUS,BATTERY,REMOTE_TODO,CPU,MEM,SESSION,OFFWORK]] {
            for quotas in 0..=3 {for battery in [false,true] {
                let mut layout=Layout::new(battery,quotas,true,true,false,true,true,false,false,false,false,false);
                layout.reorder(&order);
                let (clock,weather)=match (layout.x[CLOCK],layout.x[WEATHER]) {(Some(c),Some(w))=>(c,w),_=>panic!("时钟与天气都应就位：{layout:?}")};
                assert!(weather>clock+22.0+6.9,"天气应紧跟时钟右侧：时钟 {clock}，天气 {weather}");
                // 相邻排列的时钟与天气保持标准组件间距。
                assert!((weather-clock-(38.0+44.0)/2.0-12.0).abs()<0.01);
                let mut boxes:Vec<_>=layout.x.iter().enumerate().filter_map(|(i,x)|x.map(|x|(x-layout.widths[i]/2.0,x+layout.widths[i]/2.0))).collect();
                boxes.sort_by(|a,b|a.0.total_cmp(&b.0));
                assert!(boxes.windows(2).all(|p|p[1].0-p[0].1>=6.9));
                assert!(boxes.last().unwrap().1<=layout.width/2.0-15.9);
                assert!(layout.clearance(WEATHER)>0.99,"天气与额度环不应对撞：{layout:?}");
            }}
        }
    }
    #[test]
    fn weather_chip_widens_symmetrically_without_overlaps(){
        let mut layout=Layout::new(true,3,true,true,false,true,true,false,false,false,false,false);
        let before=layout.x.clone();
        layout.widen(WEATHER,18.0);
        assert!((layout.widths[WEATHER]-56.0).abs()<0.01);
        for (slot,x) in layout.x.iter().enumerate() {
            match (slot,x) {
                (crate::bar_layout::WEATHER,Some(_))=>{},
                (_,Some(x))=>assert!((*x-before[slot].unwrap()).abs()>8.0,"其余槽位应被推开：{slot}"),
                (_,None)=>{},
            }
        }
        let mut boxes:Vec<_>=layout.x.iter().enumerate().filter_map(|(i,x)|x.map(|x|(x-layout.widths[i]/2.0,x+layout.widths[i]/2.0))).collect();
        boxes.sort_by(|a,b|a.0.total_cmp(&b.0));
        assert!(boxes.windows(2).all(|p|p[1].0-p[0].1>=6.9));
        // 未就位的槽位调用 widen 应是空操作。
        let mut empty=Layout::new(true,0,true,true,false,true,false,false,false,false,false,false);
        let width=empty.width;empty.widen(WEATHER,20.0);
        assert_eq!(empty.width,width);
    }
    #[test]
    fn replacing_battery_moves_continuously_and_supports_an_instant_state(){
        let before=Layout::new(true,1,true,false,false,true,false,false,false,false,false,false);let after=Layout::new(false,1,true,false,false,true,false,false,false,false,false,false);
        let mut motion=Motion::default();motion.step(before.clone(),0.0,true);
        motion.step(after.clone(),1.0/60.0,true);let mid=motion.current().x[QUOTA].unwrap();
        assert!(mid<before.x[QUOTA].unwrap()&&mid>after.x[QUOTA].unwrap());
        for _ in 0..120 {motion.step(after.clone(),1.0/60.0,true);}
        assert!((motion.current().x[QUOTA].unwrap()-after.x[QUOTA].unwrap()).abs()<0.01);
        motion.step(before.clone(),1.0/60.0,false);assert_eq!(motion.current().x,before.x);
    }

    #[test]
    fn todo_nudge_slot_does_not_collide_with_quota_overflow(){
        for quotas in 0..=8 {
            let mut layout=Layout::new(true,quotas,true,true,false,true,true,true,false,false,false,false);
            layout.reorder(&DEFAULT_ORDER);
            assert!(layout.x[REMOTE_TODO].is_some(),"待办图标应就位：{layout:?}");
            assert_eq!(layout.quota_slots().count(),quotas);
            let mut boxes:Vec<_>=layout.x.iter().enumerate().filter_map(|(i,x)|x.map(|x|(x-layout.widths[i]/2.0,x+layout.widths[i]/2.0))).collect();
            boxes.sort_by(|a,b|a.0.total_cmp(&b.0));
            assert!(boxes.windows(2).all(|p|p[1].0-p[0].1>=6.9),"待办图标不能与额度环重叠：{layout:?}");
            if quotas>3 {
                let overflow=quota_slot(3);
                assert_ne!(overflow,REMOTE_TODO,"溢出额度槽不能占用待办槽");
                assert_ne!(overflow,CPU,"溢出额度槽不能占用 CPU");
                assert_ne!(overflow,MEM,"溢出额度槽不能占用内存");
                assert_ne!(overflow,SESSION,"溢出额度槽不能占用会话槽");
                assert_ne!(overflow,OFFWORK,"溢出额度槽不能占用下班倒计时");
                assert!(overflow>OFFWORK);
            }
        }
    }

    #[test]
    fn offwork_defaults_after_weather_and_can_move_first(){
        let mut layout=Layout::new(true,0,true,true,false,true,true,false,false,false,false,true);
        let (weather,off)=(layout.x[WEATHER].unwrap(),layout.x[OFFWORK].unwrap());
        assert!((off-weather-(WEATHER_WIDTH+OFFWORK_WIDTH)/2.0-12.0).abs()<0.01,"下班倒计时应紧跟天气");
        let mut order=DEFAULT_ORDER.to_vec();
        let from=order.iter().position(|slot|*slot==OFFWORK).unwrap();
        let slot=order.remove(from);
        order.insert(0,slot);
        layout.reorder(&order);
        let left=layout.x.iter().flatten().copied().fold(f32::INFINITY,f32::min);
        assert!((layout.x[OFFWORK].unwrap()-left).abs()<0.01);
    }
    #[test]
    fn insert_after_keeps_outer_margins_centered(){
        let order=[BATTERY,QUOTA,CPU,MEM,PET,CLOCK,OFFWORK,WEATHER,FOCUS,REMOTE_TODO,MUSIC,SESSION];
        let mut layout=Layout::new(false,2,false,false,false,true,true,false,true,true,false,true);
        layout.reorder(&order);
        layout.widen_clock(24.0);
        let clock_before=layout.x[CLOCK].unwrap();
        let offwork_before=layout.x[OFFWORK].unwrap();
        let width_before=layout.width;
        layout.insert_after(CLOCK,68.0);
        assert!((layout.width-(width_before+68.0)).abs()<0.01);
        assert!((layout.x[OFFWORK].unwrap()-layout.x[CLOCK].unwrap()-(offwork_before-clock_before+68.0)).abs()<0.01,"插入后相邻项间距应增加 extra");
        let mut boxes:Vec<_>=layout.x.iter().enumerate().filter_map(|(i,x)|x.map(|x|(x-layout.widths[i]/2.0,x+layout.widths[i]/2.0))).collect();
        boxes.sort_by(|a,b|a.0.total_cmp(&b.0));
        let left_margin=boxes.first().unwrap().0-(-layout.width/2.0);
        let right_margin=layout.width/2.0-boxes.last().unwrap().1;
        assert!((left_margin-16.0).abs()<0.5,"左侧留白应保持对称：{left_margin}");
        assert!((right_margin-16.0).abs()<0.5,"右侧留白应保持对称：{right_margin}");
    }
    #[test]
    fn countdown_grows_the_bar_until_the_screen_cap(){
        let mut layout=Layout::new(true,1,true,true,false,true,true,false,true,true,false,true);
        let mut baseline=layout.clone();
        baseline.hide_slot(OFFWORK);
        assert!(layout.width>baseline.width+20.0,"倒计时应把岛拉长");
        layout.fit_within(608.0);
        assert!(layout.x[OFFWORK].is_some() && layout.x[CLOCK].is_some());
        assert!(layout.x[CPU].is_some() && layout.x[MEM].is_some(),"未顶到屏幕边时不能收起 CPU 和内存");
        let mut crowded=Layout::new(true,1,true,true,false,true,true,false,true,true,false,true);
        let cap=baseline.width;
        crowded.fit_within(cap);
        assert!(crowded.width<=cap+0.5);
        assert!(crowded.x[OFFWORK].is_some() && crowded.x[CLOCK].is_some());
        assert!(crowded.x[MEM].is_none() || crowded.x[CPU].is_none(),"超过上限时先收起内存或 CPU");
    }
}
