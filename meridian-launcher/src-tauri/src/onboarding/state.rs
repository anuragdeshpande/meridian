use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum OnboardingStep {
    Welcome,
    Hotkey,
    InteractivePreview,
    Permissions,
    Personalize,
    AiSetup,
    Ready,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OnboardingState {
    pub current: OnboardingStep,
    pub total: u8,
    pub position: u8, // 1-indexed for display
    pub is_macos: bool,
    pub resumed_from_relaunch: bool,
}

pub fn step_order(_is_macos: bool) -> Vec<OnboardingStep> {
    vec![
        OnboardingStep::Welcome,
        OnboardingStep::Hotkey,
        OnboardingStep::InteractivePreview,
        OnboardingStep::Permissions,
        OnboardingStep::Personalize,
        OnboardingStep::AiSetup,
        OnboardingStep::Ready,
    ]
}

pub fn initial(is_macos: bool) -> OnboardingState {
    let order = step_order(is_macos);
    OnboardingState {
        current: order[0],
        total: order.len() as u8,
        position: 1,
        is_macos,
        resumed_from_relaunch: false,
    }
}

pub fn advance(state: OnboardingState) -> OnboardingState {
    let order = step_order(state.is_macos);
    let idx = order.iter().position(|s| *s == state.current).unwrap_or(0);
    let next_idx = (idx + 1).min(order.len() - 1);
    OnboardingState {
        current: order[next_idx],
        total: order.len() as u8,
        position: (next_idx + 1) as u8,
        is_macos: state.is_macos,
        resumed_from_relaunch: false,
    }
}

pub fn go_back(state: OnboardingState) -> OnboardingState {
    let order = step_order(state.is_macos);
    let idx = order.iter().position(|s| *s == state.current).unwrap_or(0);
    let prev_idx = idx.saturating_sub(1);
    OnboardingState {
        current: order[prev_idx],
        total: order.len() as u8,
        position: (prev_idx + 1) as u8,
        is_macos: state.is_macos,
        resumed_from_relaunch: false,
    }
}

pub fn go_to_step(state: OnboardingState, target: OnboardingStep) -> OnboardingState {
    let order = step_order(state.is_macos);
    let idx = order.iter().position(|s| *s == target).unwrap_or(0);
    OnboardingState {
        current: order[idx],
        total: order.len() as u8,
        position: (idx + 1) as u8,
        is_macos: state.is_macos,
        resumed_from_relaunch: false,
    }
}

pub fn resume_at(is_macos: bool, target: OnboardingStep) -> OnboardingState {
    let order = step_order(is_macos);
    let idx = order.iter().position(|s| *s == target).unwrap_or(0);
    OnboardingState {
        current: order[idx],
        total: order.len() as u8,
        position: (idx + 1) as u8,
        is_macos,
        resumed_from_relaunch: order[idx] != OnboardingStep::Welcome,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXPECTED: [OnboardingStep; 7] = [
        OnboardingStep::Welcome,
        OnboardingStep::Hotkey,
        OnboardingStep::InteractivePreview,
        OnboardingStep::Permissions,
        OnboardingStep::Personalize,
        OnboardingStep::AiSetup,
        OnboardingStep::Ready,
    ];

    #[test]
    fn order_is_platform_uniform() {
        assert_eq!(step_order(true), EXPECTED.to_vec());
        assert_eq!(step_order(false), EXPECTED.to_vec());
    }

    #[test]
    fn order_has_seven_steps() {
        assert_eq!(step_order(true).len(), 7);
    }

    #[test]
    fn hotkey_and_interactive_preview_precede_permissions() {
        let order = step_order(true);
        let hotkey = order
            .iter()
            .position(|s| *s == OnboardingStep::Hotkey)
            .unwrap();
        let preview = order
            .iter()
            .position(|s| *s == OnboardingStep::InteractivePreview)
            .unwrap();
        let perms = order
            .iter()
            .position(|s| *s == OnboardingStep::Permissions)
            .unwrap();
        assert!(hotkey < preview);
        assert!(preview < perms);
    }

    #[test]
    fn initial_starts_at_welcome_position_one() {
        let s = initial(true);
        assert_eq!(s.current, OnboardingStep::Welcome);
        assert_eq!(s.position, 1);
        assert_eq!(s.total, 7);
        assert!(s.is_macos);
    }

    #[test]
    fn advance_moves_one_step() {
        let s = advance(initial(true));
        assert_eq!(s.current, OnboardingStep::Hotkey);
        assert_eq!(s.position, 2);
    }

    #[test]
    fn advance_at_last_stays_last() {
        let mut s = initial(false);
        for _ in 0..20 {
            s = advance(s);
        }
        assert_eq!(s.current, OnboardingStep::Ready);
        assert_eq!(s.position, s.total);
    }

    #[test]
    fn go_back_at_welcome_stays_welcome() {
        let s = go_back(initial(true));
        assert_eq!(s.current, OnboardingStep::Welcome);
        assert_eq!(s.position, 1);
    }

    #[test]
    fn go_back_after_advance_returns() {
        let s = go_back(advance(initial(true)));
        assert_eq!(s.current, OnboardingStep::Welcome);
        assert_eq!(s.position, 1);
    }

    #[test]
    fn go_to_step_jumps_directly() {
        let s = go_to_step(initial(true), OnboardingStep::Personalize);
        assert_eq!(s.current, OnboardingStep::Personalize);
        assert_eq!(s.position, 5);
        assert_eq!(s.total, 7);
        assert!(!s.resumed_from_relaunch);
    }

    #[test]
    fn resume_at_sets_resumed_flag_for_non_welcome_step() {
        let s = resume_at(true, OnboardingStep::Permissions);
        assert_eq!(s.current, OnboardingStep::Permissions);
        assert_eq!(s.position, 4);
        assert!(s.resumed_from_relaunch);

        let w = resume_at(true, OnboardingStep::Welcome);
        assert!(!w.resumed_from_relaunch);
    }
}
