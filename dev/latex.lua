-- 从分行后的真实水平盒读取词距和字形。按原文回查断点，不能把源文件自带的连字符算成断词。
local file = assert(io.open("lines.tsv", "w"))
local fontdata = font.getfont(font.current())
local em, space = fontdata.parameters.quad, fontdata.parameters.space
file:write("字体\t", fontdata.fullname, "\t", em, "\t", space, "\n")
for char, record in pairs(fontdata.characters) do
  if char < 0x3000 then file:write("字宽\t", char, "\t", record.width, "\n") end
end

local function collect(head, parent, text, spaces)
  for item in node.traverse(head) do
    local kind = node.type(item.id)
    if kind == "glyph" then
      if item.components then
        collect(item.components, parent, text, spaces)
      else
        text[#text + 1] = utf8.char(item.char)
      end
    elseif kind == "disc" and item.replace then
      collect(item.replace, parent, text, spaces)
    elseif kind == "glue" and (item.subtype == 13 or item.subtype == 14) then
      text[#text + 1] = " "
      local width = node.effective_glue(item, parent)
      local x = node.rangedimensions(parent, parent.head, item)
      -- rangedimensions 的右端不含。和独立读出的实际胶宽互相核对，允许取整相差一个 sp。
      assert(math.abs(node.rangedimensions(parent, item, item.next) - width) <= 1)
      spaces[#spaces + 1] = x / em .. ":" .. width / space
    end
  end
end

function record()
  file:write("段落\n")
  for line in node.traverse_id(node.id("hlist"), tex.box[0].list) do
    local text, spaces = {}, {}
    collect(line.head, line, text, spaces)
    local used = node.rangedimensions(line, line.head)
    file:write("行\t", table.concat(text), "\t", table.concat(spaces, ","), "\t", (used - line.width) / em, "\n")
  end
end

function finish() file:close() end
