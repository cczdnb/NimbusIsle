//! 用户指定的倒数日。最多三条，只记名字和日期。
use chrono::{Datelike, NaiveDate};

pub const MAX: usize = 3;
const NAME_CHARS: usize = 8;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Countdown {
    pub name: String,
    pub date: NaiveDate,
    /// 岛上只显示打开了这一项的那一条。
    pub on_island: bool,
}

pub fn parse(text: &str) -> Vec<Countdown> {
    let mut items = Vec::new();
    let mut explicit = false;
    for piece in text.split('|') {
        let mut parts = piece.split('\t');
        let Some(name) = parts.next().and_then(clean_name) else { continue };
        let Some(date) = parts.next().and_then(|date| NaiveDate::parse_from_str(date.trim(), "%Y-%m-%d").ok()) else { continue };
        let on_island = match parts.next() {
            Some(flag) => { explicit = true; flag.trim() == "1" }
            None => false,
        };
        if items.iter().any(|item: &Countdown| item.date == date && item.name == name) { continue; }
        items.push(Countdown { name, date, on_island });
    }
    items.sort_by_key(|item| item.date);
    items.truncate(MAX);
    if explicit {
        let mut shown = false;
        for item in &mut items {
            if item.on_island && shown { item.on_island = false; }
            shown |= item.on_island;
        }
    } else if let Some(index) = items.iter().position(|item| item.date >= chrono::Local::now().date_naive()).or_else(|| items.len().checked_sub(1)) {
        if let Some(item) = items.get_mut(index) { item.on_island = true; }
    }
    items
}

pub fn format(items: &[Countdown]) -> String {
    let mut items = items.to_vec();
    items.sort_by_key(|item| item.date);
    items.truncate(MAX);
    let mut shown = false;
    items.iter_mut().for_each(|item| {
        if item.on_island && shown { item.on_island = false; }
        shown |= item.on_island;
    });
    items.iter().filter_map(|item| clean_name(&item.name).map(|name| format!("{name}\t{}\t{}", item.date.format("%Y-%m-%d"), u8::from(item.on_island)))).collect::<Vec<_>>().join("|")
}

pub fn clean_name(name: &str) -> Option<String> {
    let name: String = name.trim().chars().filter(|ch| !ch.is_control() && *ch != '|' && *ch != '\t').take(NAME_CHARS).collect();
    (!name.is_empty()).then_some(name)
}

pub fn days_from(date: NaiveDate, today: NaiveDate) -> i64 {
    (date - today).num_days()
}

pub fn phrase(date: NaiveDate, today: NaiveDate) -> String {
    match days_from(date, today) {
        0 => "今天".into(),
        days if days > 0 => format!("还有 {days} 天"),
        days => format!("已过 {} 天", -days),
    }
}

/// 岛上只显示最近一条还没过完的。都过了就不占顶栏。
#[derive(Clone, Debug)]
pub struct Draft {
    pub name: String,
    pub year: i32,
    pub month: u32,
    pub day: u32,
}

impl Draft {
    pub fn today() -> Self {
        let today = chrono::Local::now().date_naive();
        Self { name: String::new(), year: today.year(), month: today.month(), day: today.day() }
    }

    pub fn countdown(&self) -> Option<Countdown> {
        let name = clean_name(&self.name)?;
        let date = NaiveDate::from_ymd_opt(self.year, self.month, self.day)?;
        Some(Countdown { name, date, on_island: false })
    }
}

/// 岛上只显示设置里打开的那一条。没打开任何一条时不占顶栏。
pub fn island_label(items: &[Countdown], today: NaiveDate) -> Option<String> {
    items.iter().find(|item| item.on_island).map(|item| match days_from(item.date, today) {
        0 => format!("{} 今天", item.name),
        days if days > 0 => format!("{} {days}天", item.name),
        days => format!("{} 已过{}天", item.name, -days),
    })
}

pub fn show_on_island(items: &mut [Countdown], index: usize) {
    for (i, item) in items.iter_mut().enumerate() { item.on_island = i == index; }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(text: &str) -> NaiveDate { NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap() }

    #[test]
    fn three_items_roundtrip_and_the_island_keeps_the_nearest_open_one() {
        let stored = format(&[
            Countdown { name: "旅行".into(), date: day("2026-12-20"), on_island: true },
            Countdown { name: "春节".into(), date: day("2027-02-06"), on_island: true },
            Countdown { name: "过了".into(), date: day("2026-01-01"), on_island: false },
            Countdown { name: "第四条".into(), date: day("2027-05-01"), on_island: false },
        ]);
        let items = parse(&stored);
        assert_eq!(items.len(), 3);
        assert_eq!(items[0].name, "过了");
        assert_eq!(items.iter().filter(|item| item.on_island).count(), 1);
        assert!(items.iter().any(|item| item.name == "旅行" && item.on_island));
        assert_eq!(phrase(day("2027-02-06"), day("2026-12-20")), "还有 48 天");
        assert_eq!(phrase(day("2026-12-20"), day("2026-12-20")), "今天");
        assert_eq!(phrase(day("2026-01-01"), day("2026-12-20")), "已过 353 天");
        assert_eq!(island_label(&items, day("2026-12-20")).as_deref(), Some("旅行 今天"));
        assert_eq!(island_label(&items, day("2027-03-01")).as_deref(), Some("旅行 已过71天"));
        let mut chosen = items.clone();
        show_on_island(&mut chosen, 0);
        assert!(chosen[0].on_island && chosen.iter().filter(|item| item.on_island).count() == 1);
        assert!(island_label(&chosen, day("2026-12-20")).unwrap().starts_with("过了"));
        assert!(parse(" \t2026-01-01|坏日期\t2026-13-01").is_empty());
    }
}
