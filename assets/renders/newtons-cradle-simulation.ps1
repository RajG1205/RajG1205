Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName PresentationCore, WindowsBase

$width = 360
$height = 150
$count = 40
$segment = $count / 4
$ballRadius = 13
$pivotY = 27
$length = 76
$pivotX = @(92, 136, 180, 224, 268)
$output = Join-Path $PSScriptRoot '..\animations\newtons-cradle.gif'
$output = [System.IO.Path]::GetFullPath($output)
$frames = [System.Collections.Generic.List[System.Drawing.Bitmap]]::new()

for ($frameIndex = 0; $frameIndex -lt $count; $frameIndex++) {
    $phase = [int][Math]::Floor($frameIndex / $segment)
    $t = ($frameIndex % $segment) / $segment
    $theta = 0.48
    $activeBall = 0

    switch ($phase) {
        0 { $activeBall = 0; $theta = -0.48 * [Math]::Cos([Math]::PI / 2 * $t) }
        1 { $activeBall = 4; $theta =  0.48 * [Math]::Sin([Math]::PI / 2 * $t) }
        2 { $activeBall = 4; $theta =  0.48 * [Math]::Cos([Math]::PI / 2 * $t) }
        3 { $activeBall = 0; $theta = -0.48 * [Math]::Sin([Math]::PI / 2 * $t) }
    }

    $bitmap = [System.Drawing.Bitmap]::new($width, $height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.Clear([System.Drawing.Color]::FromArgb(34, 40, 49))

    $gridPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(35, 118, 171, 174), 1)
    for ($x = 12; $x -lt $width; $x += 24) { $graphics.DrawLine($gridPen, $x, 0, $x, $height) }
    for ($y = 10; $y -lt $height; $y += 24) { $graphics.DrawLine($gridPen, 0, $y, $width, $y) }
    $gridPen.Dispose()

    $framePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(180, 190, 196, 200), 4)
    $framePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $framePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
    $graphics.DrawLine($framePen, 68, 24, 292, 24)
    $graphics.DrawLine($framePen, 70, 24, 70, 125)
    $graphics.DrawLine($framePen, 290, 24, 290, 125)
    $framePen.Dispose()

    $baseBrush = [System.Drawing.Drawing2D.LinearGradientBrush]::new(
        [System.Drawing.Rectangle]::new(58, 119, 244, 17),
        [System.Drawing.Color]::FromArgb(112, 124, 132),
        [System.Drawing.Color]::FromArgb(41, 47, 54),
        [System.Drawing.Drawing2D.LinearGradientMode]::Vertical)
    $graphics.FillRectangle($baseBrush, 58, 119, 244, 17)
    $baseBrush.Dispose()

    for ($i = 0; $i -lt 5; $i++) {
        $angle = if ($i -eq $activeBall) { $theta } else { 0.0 }
        $cx = $pivotX[$i] + $length * [Math]::Sin($angle)
        $cy = $pivotY + $length * [Math]::Cos($angle)
        $linePen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(210, 204, 213, 216), 1.5)
        $graphics.DrawLine($linePen, $pivotX[$i], $pivotY, [float]$cx, [float]$cy)
        $linePen.Dispose()

        $shadowBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(65, 8, 11, 14))
        $graphics.FillEllipse($shadowBrush, [float]($cx - $ballRadius + 3), [float]($cy - $ballRadius + 5), $ballRadius * 2, $ballRadius * 2)
        $shadowBrush.Dispose()

        $ballRect = [System.Drawing.Rectangle]::new([int]($cx - $ballRadius), [int]($cy - $ballRadius), $ballRadius * 2, $ballRadius * 2)
        $ballPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
        $ballPath.AddEllipse($ballRect)
        $ballBrush = [System.Drawing.Drawing2D.PathGradientBrush]::new($ballPath)
        $ballBrush.CenterColor = [System.Drawing.Color]::FromArgb(244, 247, 246)
        $ballBrush.SurroundColors = @([System.Drawing.Color]::FromArgb(74, 84, 92))
        $ballBrush.CenterPoint = [System.Drawing.PointF]::new([float]($cx - 4), [float]($cy - 5))
        $graphics.FillEllipse($ballBrush, $ballRect)
        $shine = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(185, 255, 255, 255))
        $graphics.FillEllipse($shine, [float]($cx - 7), [float]($cy - 8), 5, 3)
        $shine.Dispose(); $ballBrush.Dispose(); $ballPath.Dispose()
    }

    $graphics.Dispose()
    $frames.Add($bitmap)
}

$gif = [System.Windows.Media.Imaging.GifBitmapEncoder]::new()
foreach ($frame in $frames) {
    $stream = [System.IO.MemoryStream]::new()
    $frame.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png)
    $stream.Position = 0
    $decoder = [System.Windows.Media.Imaging.BitmapDecoder]::Create(
        $stream,
        [System.Windows.Media.Imaging.BitmapCreateOptions]::PreservePixelFormat,
        [System.Windows.Media.Imaging.BitmapCacheOption]::OnLoad)
    $gif.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($decoder.Frames[0]))
    $stream.Dispose()
    $frame.Dispose()
}
$file = [System.IO.File]::Create($output)
$gif.Save($file)
$file.Dispose()

# Add the standard Netscape extension so GitHub loops the pre-rendered motion.
$bytes = [System.IO.File]::ReadAllBytes($output)
$tableBytes = if (($bytes[10] -band 0x80) -ne 0) { 3 * [Math]::Pow(2, (($bytes[10] -band 0x07) + 1)) } else { 0 }
$insertAt = 13 + [int]$tableBytes
$loop = [byte[]](0x21, 0xFF, 0x0B, 0x4E, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2E, 0x30, 0x03, 0x01, 0x00, 0x00, 0x00)
$result = [byte[]]::new($bytes.Length + $loop.Length)
[Array]::Copy($bytes, 0, $result, 0, $insertAt)
[Array]::Copy($loop, 0, $result, $insertAt, $loop.Length)
[Array]::Copy($bytes, $insertAt, $result, $insertAt + $loop.Length, $bytes.Length - $insertAt)
[System.IO.File]::WriteAllBytes($output, $result)
Write-Output "Wrote $output"
