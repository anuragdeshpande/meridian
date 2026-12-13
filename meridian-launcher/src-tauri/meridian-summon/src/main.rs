use std::process::ExitCode;

fn main() -> ExitCode {
    match meridian_summon::run(std::env::args_os().skip(1)) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("meridian-summon: {error}");
            ExitCode::FAILURE
        }
    }
}
