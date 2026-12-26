import AppKit
import SwiftUI

private func hexToHSB(_ hex: String) -> (h: Double, s: Double, b: Double) {
    let cleaned = hex.trimmingCharacters(in: CharacterSet(charactersIn: "# "))
    guard cleaned.count == 6, let value = UInt64(cleaned, radix: 16) else {
        return (0, 0, 0.5)
    }
    let r = Double((value >> 16) & 0xFF) / 255.0
    let g = Double((value >> 8) & 0xFF) / 255.0
    let b = Double(value & 0xFF) / 255.0
    let maxC = max(r, g, b)
    let minC = min(r, g, b)
    let delta = maxC - minC
    var h = 0.0
    if delta > 0 {
        if maxC == r {
            h = 60.0 * (((g - b) / delta).truncatingRemainder(dividingBy: 6.0))
        } else if maxC == g {
            h = 60.0 * (((b - r) / delta) + 2.0)
        } else {
            h = 60.0 * (((r - g) / delta) + 4.0)
        }
        if h < 0 { h += 360.0 }
    }
    let s = maxC == 0 ? 0 : (delta / maxC)
    return (h, s, maxC)
}

private func hsbToColor(h: Double, s: Double, b: Double) -> Color {
    let hue = ((h.truncatingRemainder(dividingBy: 360.0)) + 360.0).truncatingRemainder(dividingBy: 360.0)
    return Color(hue: hue / 360.0, saturation: s, brightness: b)
}

/// 5-stop shortest-arc HSV/HSB hue-arc interpolation (matching Archipelago's StorePrototypeCatalog).
private func hueArcColors(from hexA: String, to hexB: String, intermediateStops: Int = 3) -> [Color] {
    let (h1, s1, b1) = hexToHSB(hexA)
    let (h2, s2, b2) = hexToHSB(hexB)
    var deltaH = h2 - h1
    if deltaH > 180.0 { deltaH -= 360.0 }
    if deltaH <= -180.0 { deltaH += 360.0 }
    let totalSegments = max(1, intermediateStops + 1)
    return (0...totalSegments).map { idx in
        let t = Double(idx) / Double(totalSegments)
        return hsbToColor(h: h1 + deltaH * t, s: s1 + (s2 - s1) * t, b: b1 + (b2 - b1) * t)
    }
}

@available(macOS 14.0, *)
struct MeridianAppIconView: View {
    let canvasSize: CGFloat = 1024
    var isDev: Bool = false
    var fullBleed: Bool = false

    private var bodySize: CGFloat { fullBleed ? 1024 : 824 }
    private var cornerRadius: CGFloat { fullBleed ? 230 : 185.4 }
    private var markScale: CGFloat { fullBleed ? 1.18 : 1.0 }

    private var gradientColors: [Color] {
        if isDev {
            return hueArcColors(from: "#475569", to: "#6366F1")
        }
        // Archipelago Meridian canonical Cobalt -> Indigo -> Violet 5-stop hue-arc gradient
        return hueArcColors(from: "#3B82F6", to: "#8B5CF6")
    }

    var body: some View {
        ZStack {
            Color.clear

            ZStack {
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: gradientColors,
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )

                // Subtle top-lit specular inner rim for crisp edge separation on light & dark surfaces
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .strokeBorder(
                        LinearGradient(
                            colors: [Color.white.opacity(0.32), Color.black.opacity(0.14)],
                            startPoint: .top,
                            endPoint: .bottom
                        ),
                        lineWidth: fullBleed ? 4 : 3
                    )

                // 3 Archipelago elements + bottom-right magnifying glass (~58% uniform optical bounds)
                ZStack {
                    Capsule(style: .continuous)
                        .fill(Color.white)
                        .frame(width: 300, height: 112)
                        .offset(x: -86, y: -134)

                    Circle()
                        .fill(Color.white.opacity(0.92))
                        .frame(width: 112, height: 112)
                        .offset(x: 168, y: -134)

                    Circle()
                        .fill(Color.white.opacity(0.88))
                        .frame(width: 112, height: 112)
                        .offset(x: -178, y: 98)

                    ZStack {
                        Circle()
                            .strokeBorder(Color.white, lineWidth: 44)
                            .frame(width: 186, height: 186)

                        Capsule(style: .continuous)
                            .fill(Color.white)
                            .frame(width: 118, height: 46)
                            .rotationEffect(.degrees(45))
                            .offset(x: 88, y: 88)
                    }
                    .compositingGroup()
                    .offset(x: 65, y: 72)
                }
                .scaleEffect(markScale)
                .offset(x: 6 * markScale, y: 0)
                .shadow(color: Color.black.opacity(0.22), radius: fullBleed ? 18 : 14, x: 0, y: 8)
            }
            .compositingGroup()
            .frame(width: bodySize, height: bodySize)
            .shadow(
                color: fullBleed ? Color.clear : Color.black.opacity(0.24),
                radius: fullBleed ? 0 : 20,
                x: 0,
                y: fullBleed ? 0 : 12
            )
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
            Capsule(style: .continuous)
                .fill(Color.black)
                .frame(width: 8.4 * scale, height: 3.3 * scale)
                .offset(x: -2.4 * scale, y: -3.4 * scale)

            Circle()
                .fill(Color.black)
                .frame(width: 3.3 * scale, height: 3.3 * scale)
                .offset(x: 4.4 * scale, y: -3.4 * scale)

            Circle()
                .fill(Color.black)
                .frame(width: 3.3 * scale, height: 3.3 * scale)
                .offset(x: -4.4 * scale, y: 3.3 * scale)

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
    let iconsetURL = iconsURL.appendingPathComponent("AppIcon.iconset", isDirectory: true)
    try fm.createDirectory(at: iconsetURL, withIntermediateDirectories: true)
    try fm.createDirectory(at: iconsURL.appendingPathComponent("dev", isDirectory: true), withIntermediateDirectories: true)

    let master = renderCGImage(MeridianAppIconView(isDev: false, fullBleed: false), pixelSize: 1024)
    let fullBleedMaster = renderCGImage(MeridianAppIconView(isDev: false, fullBleed: true), pixelSize: 1024)
    let devMaster = renderCGImage(MeridianAppIconView(isDev: true, fullBleed: false), pixelSize: 1024)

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

    // Full-bleed edge-to-edge squircle exports for webviews, Settings, Onboarding & docs
    try writeResizedPNG(fullBleedMaster, pixels: 142, points: 142, to: rootURL.appendingPathComponent("meridian-launcher/src/resources/images/Square142x142Logo.png"))
    try writeResizedPNG(fullBleedMaster, pixels: 512, points: 512, to: rootURL.appendingPathComponent("meridian-launcher/static/app-icon.png"))
    try writeResizedPNG(fullBleedMaster, pixels: 64, points: 64, to: rootURL.appendingPathComponent("meridian-launcher/static/favicon.png"))
    try writeResizedPNG(fullBleedMaster, pixels: 512, points: 512, to: rootURL.appendingPathComponent("docs/images/app-icon.png"))

    // Pure monochrome black template for macOS menu bar
    let menuBarCG = renderCGImage(MeridianMenuBarIconView(size: 36), pixelSize: 36)
    let menuRep = NSBitmapImageRep(cgImage: menuBarCG)
    menuRep.size = NSSize(width: 36, height: 36)
    let menuData = menuRep.representation(using: .png, properties: [:])!
    try menuData.write(to: iconsURL.appendingPathComponent("MenuBarIconTemplate36x36.png"))

    print("Generated Meridian Cobalt-Indigo-Violet hue-arc app icons and monochrome menu bar template successfully.")
}

try MainActor.assumeIsolated {
    try main()
}
