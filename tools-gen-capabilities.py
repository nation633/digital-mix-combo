# Generates capabilities.json (kept in the repo so the objects always match src/settings.ts).
import json
from collections import OrderedDict as O
B={"type":{"bool":True}}; N={"type":{"numeric":True}}; T={"type":{"text":True}}
F={"type":{"fill":{"solid":{"color":True}}}}; FF={"type":{"formatting":{"fontFamily":True}}}; FS={"type":{"formatting":{"fontSize":True}}}
def E(items): return {"type":{"enumeration":[{"value":v,"displayName":d} for v,d in items]}}
def font(p): return [(p+"OverrideFont",B),(p+"FontFamily",FF),(p+"FontSize",FS),(p+"Bold",B),(p+"Italic",B)]
def obj(name, display, props): return name, O(displayName=display, properties=O(props))
UNITS=[("measure","Measure format"),("auto","Auto"),("none","None"),("K","Thousands"),("M","Millions"),("B","Billions")]
LS=[("solid","Solid"),("dashed","Dashed"),("dotted","Dotted")]
def ref(i): return [("on%d"%i,B),("value%d"%i,N),("label%d"%i,T),("color%d"%i,F),("axis%d"%i,E([("primary","Primary"),("secondary","Secondary")])),("style%d"%i,E(LS))]
objects=O([
 obj("text","Text",[("globalFontFamily",FF)]),
 obj("special","Special categories",[("specialLabels",T),("matchMode",E([("ignoreCase","Ignore case"),("exact","Exact")])),("breakLines",B),("lineMode",E([("hide","Hide"),("point","Unconnected marker")])),("pin",E([("none","Keep order"),("first","First"),("last","Last")])),("ownScale",B),("useColor",B),("color",F)]),
 obj("columns","Columns",[("mode",E([("stacked","Stacked"),("clustered","Clustered"),("stacked100","100% stacked")])),("columnGap",N),("clusterGap",N),("segmentBorder",B),("cornerRadius",N)]),
 obj("columnColors","Column colours",[("fill",F)]),
 obj("lines","Lines",[("lineWidth",N),("showMarkers",B),("markerSize",N),("smooth",B),("area",B),("areaOpacity",N),("lineAggregation",E([("auto","Auto"),("sum","Sum"),("first","First")]))]),
 obj("lineColors","Line colours & styles",[("fill",F),("style",E(LS))]),
 obj("columnLabels","Column data labels",[("show",B),("showTotals",B),("showSegments",B),("percent100",B),("autoContrast",B)]+font("columnLabel")+[("color",F)]),
 obj("lineLabels","Line data labels",[("show",B),("position",E([("auto","Auto"),("above","Above"),("below","Below")])),("useSeriesColor",B)]+font("lineLabel")+[("color",F)]),
 obj("numbers","Number format",[("displayUnits",E(UNITS)),("autoDecimals",B),("decimals",N),("suffix",T)]),
 obj("xAxis","X-axis",[("show",B)]+font("x")+[("color",F),("axisType",E([("categorical","Categorical"),("continuous","Continuous")])),("hierarchy",E([("concat","Join"),("deepest","Deepest")])),("labelAngle",E([("auto","Auto"),("0","Horizontal"),("45","45"),("90","Vertical")])),("overflow",E([("auto","Auto"),("wrap","Wrap"),("truncate","Truncate")])),("crowded",E([("thin","Thin"),("scroll","Scroll")])),("minStep",N),("showTitle",B),("titleText",T)]),
 obj("yAxis","Y-axis",[("show",B)]+font("y")+[("color",F),("startAtZero",B),("showGridlines",B),("gridColor",F),("showTitle",B),("titleText",T),("lineAxis",E([("auto","Auto"),("primary","Primary"),("secondary","Secondary")])),("showSecondary",B),("secondaryTitleText",T)]),
 obj("refLines","Reference lines",[("show",B)]+ref(1)+ref(2)+ref(3)+font("ref")),
 obj("legend","Legend",[("show",B),("autoHide",B),("position",E([("top","Top"),("bottom","Bottom"),("left","Left"),("right","Right")])),("sort",E([("data","Data order"),("az","A to Z"),("za","Z to A")]))]+font("legend")+[("color",F)]),
 obj("smallMultiples","Small multiples",[("columns",N),("scale",E([("shared","Shared"),("independent","Independent")])),("gap",N),("showTitles",B)]+font("smTitle")+[("titleColor",F),("showBorder",B),("borderColor",F)]),
 obj("plotArea","Plot area",[("background",F),("showBorder",B),("borderColor",F)]),
])
roles=[
 O(name="category",displayName="X-axis",kind="Grouping",description="Any category on the horizontal axis: text, number, date or a hierarchy. Power BI's sort order is kept."),
 O(name="columnValues",displayName="Column y-axis",kind="Measure",description="Optional. One or more measures drawn as columns (stacked, clustered or 100% stacked)."),
 O(name="lineValues",displayName="Line y-axis",kind="Measure",description="Optional. One or more measures drawn as lines, on the column axis or a secondary axis."),
 O(name="columnLegend",displayName="Column legend",kind="Grouping",description="Optional. Splits the columns into stacked segments per legend value."),
 O(name="smallMultiples",displayName="Small multiples",kind="Grouping",description="Optional. One chart panel per value."),
 O(name="tooltips",displayName="Tooltips",kind="Measure",description="Optional extra measures shown in the hover tooltip."),
]
mapping=O(
 conditions=[O(category={"max":4},columnLegend={"max":1},smallMultiples={"max":1})],
 categorical=O(
  categories=O(select=[{"for":{"in":"category"}},{"for":{"in":"smallMultiples"}}],dataReductionAlgorithm={"top":{"count":30000}}),
  values=O(group=O(by="columnLegend",select=[{"for":{"in":"columnValues"}},{"for":{"in":"lineValues"}},{"for":{"in":"tooltips"}}],dataReductionAlgorithm={"top":{"count":60}}))
 )
)
caps=O(
 dataRoles=roles,
 dataViewMappings=[mapping],
 objects=objects,
 tooltips=O(supportedTypes=O(default=True,canvas=True),roles=["tooltips"],supportEnhancedTooltips=True),
 drilldown=O(roles=["category"]),
 sorting=O(default=O()),
 supportsHighlight=False,
 supportsLandingPage=True,
 supportsEmptyDataView=True,
 supportsKeyboardFocus=False,
 supportsMultiVisualSelection=True,
 privileges=[]
)
json.dump(caps,open("capabilities.json","w"),indent=2,ensure_ascii=False); open("capabilities.json","a").write("\n")
print("capabilities.json written:", len(objects), "objects")
