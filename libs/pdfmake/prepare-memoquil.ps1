# Rebuild the local pdfmake 0.3.16 variant from the unmodified distribution.
$ErrorActionPreference = 'Stop'
$source = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'build/pdfmake.min.js'))
$measure = 't.font=this.pdfDocument.provideFont(r,i,s),'
$render = 'wordCount:1,link:a.link'
foreach ($token in @($measure, $render)) {
  if ([regex]::Matches($source, [regex]::Escape($token)).Count -ne 1) {
    throw 'Unexpected pdfmake build. Review TextInlines.measure and Renderer.renderLine.'
  }
}

# Choose the font before measuring each inline so line breaks use the rendered width.
$replacement = @'
t.font=this.pdfDocument.provideFont(r,i,s);
{
  const fallback = id.getStyleProperty(t,n,'fallbackFont',null);
  const covers = (font, char) => /\s/.test(char) || font.font.hasGlyphForCodePoint(char.codePointAt(0));
  if (fallback && fallback !== r && t.text) {
    const chars = Array.from(t.text);
    if (!chars.every(char => covers(t.font, char))) {
      const alt = this.pdfDocument.provideFont(fallback,i,s);
      if (chars.every(char => covers(alt, char))) t.font = alt;
    }
  }
  // Both bundled font families supply upright faces only.
  t.oblique = s ? 12 : 0;
}
'@
$source = $source.Replace($measure, $replacement).Replace($render, 'oblique:a.oblique,' + $render)
$source = $source.Replace('//# sourceMappingURL=pdfmake.min.js.map', '')
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'build/pdfmake.memoquil.min.js'), $source)
