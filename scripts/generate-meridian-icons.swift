import AppKit
import SwiftUI

@available(macOS 14.0, *)
struct MeridianAppIconView: View {
    let canvasSize: CGFloat = 1024
    // Apple macOS HIG icon grid: 824x824 continuous squircle inside 1024x1024 canvas
    let bodySize: CGFloat = 824
    let cornerRadius: CGFloat = 185.4
    var isDev: Bool = false

    var body: some View {
        ZStack {
            Color.clear

            ZStack {
                // Solid flat pure-neutral obsidian monochrome surface (no color tint, no outer rim)
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(isDev ? Color(white: 0.14) : Color(white: 0.08))

                // 3 Archipelago elements + bottom-right monochrome magnifying glass (~62% glyph coverage, ~19% optical padding)
                // Mirrors MeridianMenuBarIconView so dock/Finder/onboarding icon and menubar icon share one identity.
                ZStack {
                    // Top-left capsule
                    Capsule(style: .continuous)
                        .fill(Color(white: 0.96))
                        .frame(width: 312, height: 118)
                        .offset(x: -90, y: -140)

                    // Top-right satellite dot
                    Circle()
                        .fill(Color(white: 0.96))
                        .frame(width: 118, height: 118)
                        .offset(x: 176, y: -140)

                    // Bottom-left satellite dot
                    Circle()
                        .fill(Color(white: 0.84))
                        .frame(width: 118, height: 118)
                        .offset(x: -187, y: 102)

                    // Bottom-right magnifying glass (circle ring + 45° handle, composited cleanly)
                    ZStack {
                        Circle()
                            .strokeBorder(Color(white: 0.96), lineWidth: 46)
                            .frame(width: 194, height: 194)

                        Capsule(style: .continuous)
                            .fill(Color(white: 0.96))
                            .frame(width: 124, height: 48)
                            .rotationEffect(.degrees(45))
                            .offset(x: 92, y: 92)
                    }
                    .compositingGroup()
                    .offset(x: 68, y: 74)
                }
                .offset(x: 6, y: 0)

                // Neutral rim only for dev builds to distinguish from release; release icons have no border.
                if isDev {
                    RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.24), lineWidth: 10)
                }
            }
            .compositingGroup()
            .frame(width: bodySize, height: bodySize)
            .shadow(color: Color.black.opacity(0.28), radius: 22, x: 0, y: 12)
        }
        .frame(width: canvasSize, height: canvasSize)
    }
}

@available(macOS 14.0, *)
struct MeridianMenuBarIconView: View {
    let size: CGFloat

    var body: some View {
        let scale = size / 18.0
        ZStack {
            // 3 Archipelago elements (top capsule, top-right dot, bottom-left dot)
            // Top-left capsule
            Capsule(style: .continuous)
                .fill(Color.black)
                .frame(width: 8.4 * scale, height: 3.3 * scale)
                .offset(x: -2.4 * scale, y: -3.4 * scale)

            // Top-right satellite dot
            Circle()
                .fill(Color.black)
                .frame(width: 3.3 * scale, height: 3.3 * scale)
                .offset(x: 4.4 * scale, y: -3.4 * scale)

            // Bottom-left satellite dot
            Circle()
                .fill(Color.black)
                .frame(width: 3.3 * scale, height: 3.3 * scale)
                .offset(x: -4.4 * scale, y: 3.3 * scale)

            // 4th position (bottom-right): Magnifying glass indicating Meridian launcher in Archipelago ecosystem
            ZStack {
                Circle()
                    .strokeBorder(Color.black, lineWidth: 1.55 * scale)
                    .frame(width: 5.4 * scale, height: 5.4 * scale)

                Capsule(style: .continuous)
                    .fill(Color.black)
                    .frame(width: 3.6 * scale, height: 1.65 * scale)
                    .rotationEffect(.degrees(45))
                    .offset(x: 2.75 * scale, y: 2.75 * scale)
            }
            .offset(x: 2.2 * scale, y: 2.5 * scale)
        }
        .frame(width: size, height: size)
    }
}

@MainActor
func renderCGImage<V: View>(_ view: V, pixelSize: Int) -> CGImage {
    let renderer = ImageRenderer(content: view)
    renderer.scale = 1.0
    renderer.proposedSize = .init(width: CGFloat(pixelSize), height: CGFloat(pixelSize))
    guard let cg = renderer.cgImage else {
        fatalError("Failed to render \(pixelSize)px image")
    }
    return cg
}

@MainActor
func writeResizedPNG(_ master: CGImage, pixels: Int, points: Int, to url: URL) throws {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: pixels,
        pixelsHigh: pixels,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!
    rep.size = NSSize(width: points, height: points)
    NSGraphicsContext.saveGraphicsState()
    let ctx = NSGraphicsContext(bitmapImageRep: rep)!
    ctx.imageInterpolation = .high
    NSGraphicsContext.current = ctx
    let img = NSImage(cgImage: master, size: NSSize(width: 1024, height: 1024))
    img.draw(
        in: NSRect(x: 0, y: 0, width: points, height: points),
        from: NSRect(x: 0, y: 0, width: 1024, height: 1024),
        operation: .copy,
        fraction: 1.0
    )
    NSGraphicsContext.restoreGraphicsState()
    let data = rep.representation(using: .png, properties: [:])!
    try data.write(to: url)
}

@MainActor
func main() throws {
    let fm = FileManager.default
    let rootURL = URL(fileURLWithPath: fm.currentDirectoryPath)
    let iconsURL = rootURL.appendingPathComponent("meridian-launcher/src-tauri/icons", isDirectory: true)
    let iconsetURL = rootURL.appendingPathComponent("meridian-launcher/src-tauri/icons/AppIcon.iconset", isDirectory: true)
    try fm.createDirectory(at: iconsetURL, withIntermediateDirectories: true)
    try fm.createDirectory(at: iconsURL.appendingPathComponent("dev", isDirectory: true), withIntermediateDirectories: true)

    let master = renderCGImage(MeridianAppIconView(isDev: false), pixelSize: 1024)
    let devMaster = renderCGImage(MeridianAppIconView(isDev: true), pixelSize: 1024)

    let iconsetSpecs: [(String, Int, Int)] = [
        ("icon_16x16.png", 16, 16),
        ("icon_16x16@2x.png", 32, 16),
        ("icon_32x32.png", 32, 32),
        ("icon_32x32@2x.png", 64, 32),
        ("icon_128x128.png", 128, 128),
        ("icon_128x128@2x.png", 256, 128),
        ("icon_256x256.png", 256, 256),
        ("icon_256x256@2x.png", 512, 256),
        ("icon_512x512.png", 512, 512),
        ("icon_512x512@2x.png", 1024, 512),
    ]
    for (name, px, pt) in iconsetSpecs {
        try writeResizedPNG(master, pixels: px, points: pt, to: iconsetURL.appendingPathComponent(name))
    }

    let tauriSpecs: [(String, Int)] = [
        ("32x32.png", 32),
        ("64x64.png", 64),
        ("128x128.png", 128),
        ("128x128@2x.png", 256),
        ("icon.png", 512),
        ("dock.png", 512),
        ("Square30x30Logo.png", 30),
        ("Square44x44Logo.png", 44),
        ("Square71x71Logo.png", 71),
        ("Square89x89Logo.png", 89),
        ("Square107x107Logo.png", 107),
        ("Square142x142Logo.png", 142),
        ("Square150x150Logo.png", 150),
        ("Square284x284Logo.png", 284),
        ("Square310x310Logo.png", 310),
        ("StoreLogo.png", 50),
    ]
    for (name, px) in tauriSpecs {
        try writeResizedPNG(master, pixels: px, points: px, to: iconsURL.appendingPathComponent(name))
    }
    try writeResizedPNG(devMaster, pixels: 512, points: 512, to: iconsURL.appendingPathComponent("dev/icon.png"))
    try writeResizedPNG(master, pixels: 142, points: 142, to: rootURL.appendingPathComponent("meridian-launcher/src/resources/images/Square142x142Logo.png"))
    try writeResizedPNG(master, pixels: 512, points: 512, to: rootURL.appendingPathComponent("meridian-launcher/static/app-icon.png"))
    try writeResizedPNG(master, pixels: 64, points: 64, to: rootURL.appendingPathComponent("meridian-launcher/static/favicon.png"))
    try writeResizedPNG(master, pixels: 512, points: 512, to: rootURL.appendingPathComponent("docs/images/app-icon.png"))

    let menuBarCG = renderCGImage(MeridianMenuBarIconView(size: 36), pixelSize: 36)
    let menuRep = NSBitmapImageRep(cgImage: menuBarCG)
    menuRep.size = NSSize(width: 36, height: 36)
    let menuData = menuRep.representation(using: .png, properties: [:])!
    try menuData.write(to: iconsURL.appendingPathComponent("MenuBarIconTemplate36x36.png"))

    print("Generated Meridian minimal monochrome icons successfully.")
}

try MainActor.assumeIsolated {
    try main()
}
