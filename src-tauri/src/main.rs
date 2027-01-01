// Windows release builds must not open a console window behind the editor.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    ethereal_map_editor_lib::run()
}
