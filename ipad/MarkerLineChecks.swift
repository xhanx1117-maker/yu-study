#if SIM_CHECK
import UIKit
import PencilKit

extension StudyController {
    // Synthetic, tapered control points in a rotated/scaled local frame.
    // InkCodec.stroke would already create a mask for collinear input.
    private func markerPass(_ points:[CGPoint])->PKStroke {
        let t=CGAffineTransform(a:0.8,b:0.6,c:-0.3,d:0.4,tx:18,ty:30)
        let ink=PKInk(.marker,color:UIColor(rgb:InkPalette.green).withAlphaComponent(0.70))
        let samples=points.enumerated().map { i,p -> PKStrokePoint in
            let strength:CGFloat=i==points.count-1 ? 0.04:0.85
            let d=6+strength*28
            return PKStrokePoint(location:p.applying(t.inverted()),timeOffset:Double(i)/240,
                size:CGSize(width:d,height:d),opacity:strength,force:strength,azimuth:1.2,altitude:0.7)
        }
        return PKStroke(ink:ink,path:PKStrokePath(controlPoints:samples,creationDate:Date()),transform:t,mask:nil)
    }
    private func checkRow(_ stroke:PKStroke,_ points:[CGPoint],width:CGFloat) throws {
        try verifyRow(stroke,points,width:width,assertion:check)
    }
    // Keep the original trace sequence. Extra cases use the same predicates
    // and propagate failures without recording another success marker.
    private func requireQuickRow(_ ok:Bool,_ what:String) throws {
        if !ok {throw StudyError("Failed check: "+what)}
    }
    private func verifyRow(_ stroke:PKStroke,_ points:[CGPoint],width:CGFloat,
                           assertion check:(Bool,String) throws -> Void) throws {
        guard let mask=stroke.mask,let first=points.first,let end=points.last else {throw StudyError("no marker strip")}
        let path=stroke.path.map{$0.location.applying(stroke.transform)}
        guard path.count>=2 else {throw StudyError("empty marker path")}
        let y=path[0].y
        let box=mask.cgPath.boundingBoxOfPath.applying(stroke.transform)
        let radius=width/2
        try check(abs(path[0].x-first.x)<0.2 && abs(path[path.count-1].x-end.x)<0.2 &&
                  path.allSatisfy{abs($0.y-y)<0.05} && abs(y-first.y)<9 &&
                  abs(box.height-width)<0.25 && abs(box.width-abs(first.x-end.x)-width)<0.35,
                  "horizontal strip follows one row at selected paper width")
        let local=stroke.transform.inverted()
        for x in [box.minX+radius*0.15,box.maxX-radius*0.15] {
            try check(mask.contains(CGPoint(x:x,y:y).applying(local)) &&
                      !mask.contains(CGPoint(x:x,y:box.minY+radius*0.15).applying(local)),
                      "both tips are round")
        }
        try check(stroke.ink.inkType == .marker && stroke.ink.color.inkComponents?.rgb==InkPalette.green &&
                  abs((stroke.ink.color.inkComponents?.alpha ?? 0)-0.70)<0.02 &&
                  stroke.path.allSatisfy{abs($0.size.width-stroke.path[0].size.width)<0.02 && abs($0.force-1)<0.01},
                  "constant pressure, original green and 70% opacity")
    }
    func checkMarkerLines() throws {
        let a=CGPoint(x:100,y:155)
        try checkQuickRows(a)
        let phrase=[a,CGPoint(x:114,y:157),CGPoint(x:128,y:156)]
        let bow=[a,CGPoint(x:145,y:160),CGPoint(x:216,y:163),CGPoint(x:300,y:159),CGPoint(x:343,y:158)]
        let flick=[a,CGPoint(x:154,y:154),CGPoint(x:218,y:155),CGPoint(x:296,y:154),CGPoint(x:300,y:159)]
        let writing=[[a,CGPoint(x:103,y:157)],
                     [a,CGPoint(x:111,y:172),CGPoint(x:155,y:120)],
                     [a,CGPoint(x:150,y:125),CGPoint(x:195,y:155)],
                     [a,CGPoint(x:124,y:117),CGPoint(x:162,y:165),a],
                     [a,CGPoint(x:152,y:155),CGPoint(x:148,y:155),CGPoint(x:220,y:155)],
                     [a,CGPoint(x:133,y:169),CGPoint(x:168,y:142),CGPoint(x:187,y:161),CGPoint(x:200,y:155)]]
        for zoom:CGFloat in [0.6,1,2.17,4] {
            for mm:CGFloat in [3.3,5.3] {
                let width=mm/0.21
                for path in [phrase,bow,flick,Array(bow.reversed()),[a,CGPoint(x:130,y:156)]] {
                    let original=markerPass(path)
                    guard let line=StraightInk.finish(original,width:width,zoom:zoom,held:false,marker:true)
                        else {throw StudyError("missed quick marker at \(zoom), \(mm)")}
                    try checkRow(line,path,width:width)
                    try check(StraightInk.finish(original,width:width,zoom:zoom,held:false,marker:false)==nil &&
                              StraightInk.finish(line,width:width,zoom:zoom,held:false,marker:true)==nil,
                              "free marker and existing masks pass through")
                }
                for path in writing {
                    try check(StraightInk.finish(markerPass(path),width:width,zoom:zoom,held:false,marker:true)==nil,
                              "dot, check, corner, loop, reversal and scribble retain native samples")
                }
                let z=CGPoint(x:300,y:204)
                guard let slope=StraightInk.fit([a,CGPoint(x:200,y:181),z],width:width,zoom:zoom,held:false,marker:true),
                      var pivot=StraightInk.fit(bow,width:width,zoom:zoom,held:true,marker:true)
                    else {throw StudyError("missed diagonal or marker hold")}
                try check(slope.start==a && slope.tip==z,"intentional diagonal keeps its angle")
                for degree in 0..<360 {
                    let angle=CGFloat(degree)*CGFloat.pi/180
                    let tip=CGPoint(x:a.x+90*cos(angle),y:a.y+90*sin(angle))
                    pivot.drag(tip)
                    guard pivot.start==a,pivot.tip==tip else {throw StudyError("marker pivot \(degree)")}
                }
            }
        }
    }

    private func checkQuickRows(_ a:CGPoint) throws {
        let end=CGPoint(x:226,y:165)
        let lift=[a,CGPoint(x:130,y:156),CGPoint(x:170,y:155),CGPoint(x:212,y:155),CGPoint(x:219,y:158),end]
        let arc=[a,CGPoint(x:150,y:165.5),CGPoint(x:200,y:169),CGPoint(x:250,y:165.5),CGPoint(x:300,y:155)]
        let dense=Array(lift.dropLast())+Array(repeating:end,count:36)
        let corner=[a,CGPoint(x:150,y:162),CGPoint(x:200,y:169),CGPoint(x:250,y:162),CGPoint(x:300,y:155)]
        let offCentre=[a,CGPoint(x:144,y:162),CGPoint(x:188,y:169),CGPoint(x:244,y:162),CGPoint(x:300,y:155)]
        let drop=[a,CGPoint(x:130,y:156),CGPoint(x:170,y:155),CGPoint(x:225,y:155),end]
        var step=[a,CGPoint(x:150,y:155),CGPoint(x:200,y:155)]
        for i in 0...25 {step.append(CGPoint(x:213,y:155+CGFloat(i)*0.4))}
        step.append(end)
        let rows=[a,CGPoint(x:158,y:155),CGPoint(x:160,y:174),CGPoint(x:220,y:174),CGPoint(x:260,y:175)]
        for zoom:CGFloat in [0.6,2.22] {
            for mm:CGFloat in [3.3,5.3] {
                let width=mm/0.21
                for path in [lift,arc,Array(arc.reversed())] {
                    let stroke=markerPass(path)
                    guard let line=StraightInk.finish(stroke,width:width,zoom:zoom,held:false,marker:true)
                        else {throw StudyError("quick one-row highlight missed")}
                    try verifyRow(line,path,width:width,assertion:requireQuickRow)
                    try requireQuickRow(StraightInk.finish(stroke,width:width,zoom:zoom,held:false,marker:false)==nil,
                                        "free marker stays free on a quick row")
                }
                guard let quick=MarkerLine.endpoints(lift,width:width,zoom:zoom,held:false),
                      let cluster=MarkerLine.endpoints(dense,width:width,zoom:zoom,held:false)
                    else {throw StudyError("missed marker lift")}
                try requireQuickRow(quick.0==cluster.0 && quick.1==cluster.1 && abs(quick.0.y-a.y)<1,
                                    "lift density cannot pull the body to the tip")
                for path in [corner,offCentre,drop,step,rows] {
                    try requireQuickRow(MarkerLine.endpoints(path,width:width,zoom:zoom,held:false)==nil,
                                        "shallow corner, abrupt drop and two rows stay free")
                }
                try requireQuickRow(MarkerLine.endpoints(arc,width:width,zoom:zoom,held:true)==nil,
                                    "new row recovery never acquires a pivot")
            }
        }
    }

    // Run on the mounted zoomed canvas before adding the two ordinary test
    // marks. No artificial wait or stopped-clock flag is needed for a pass.
    func checkMarkerCapture(_ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView) throws {
        guard pad.drawing.strokes.isEmpty else {throw StudyError("marker capture needs an empty page")}
        let p=b.pens,tool=p.tool,markers=p.markers
        b.selectTint(InkPalette.green,marker:true)
        let width=p.width,enabled=p.markerLine,opacity=p.opacity
        defer {
            p.width=width;p.markerLine=enabled;p.opacity=opacity;p.markers=markers
            b.select(tool)
        }
        let a=[CGPoint(x:92,y:160),CGPoint(x:158,y:166),CGPoint(x:224,y:168),CGPoint(x:311,y:162)]
        let z=[CGPoint(x:212,y:193),CGPoint(x:198,y:195),CGPoint(x:182,y:194)]
        let one=markerPass(a),two=markerPass(z)
        let history=b.recentEdits.count
        p.markerLine=true;p.millimetres=3.3;p.opacity=0.70;b.applyPen()
        tile.canvasViewDidBeginUsingTool(pad)
        tile.canvasViewDidEndUsingTool(pad)
        p.millimetres=5.3;b.applyPen()
        tile.canvasViewDidBeginUsingTool(pad)
        var raw=pad.drawing
        raw.strokes.append(contentsOf:[one,two])
        pad.drawing=raw
        tile.canvasViewDrawingDidChange(pad)
        try check(b.sheetInk(tile.page).drawing.strokes.isEmpty,"raw movement never saved before lift")
        tile.canvasViewDidEndUsingTool(pad)
        let drawing=b.sheetInk(tile.page).drawing
        try check(drawing.strokes.count==2 && pad.drawing.strokes.count==2 &&
                  b.recentEdits.count==history+2,"one edit per contact in a combined callback")
        let encoded=InkCodec.encode(drawing,size:tile.size)
        try check(!encoded.0.isEmpty && encoded.1.count==2,"two portable rows")
        let archive=try PKDrawing(data:drawing.dataRepresentation())
        let portable=InkCodec.decode(InkPage(page:tile.page,strokes:encoded.1,pencilKit:nil,projection:2),size:tile.size)
        for saved in [drawing,pad.drawing,archive,portable] {
            try check(saved.strokes.count==2,"marker pair survives round-trip")
            try checkRow(saved.strokes[0],a,width:3.3/0.21)
            try checkRow(saved.strokes[1],z,width:5.3/0.21)
        }
        b.travel(redo:false)
        try check(pad.drawing.strokes.count==1,"one undo removes only the second highlight")
        b.travel(redo:true)
        try check(pad.drawing.strokes.count==2,"redo restores the pair")
        p.markerLine=false
        tile.canvasViewDidBeginUsingTool(pad)
        tile.canvasViewDidEndUsingTool(pad)
        p.markerLine=true
        var delayed=pad.drawing
        delayed.strokes.append(one)
        pad.drawing=delayed
        tile.canvasViewDrawingDidChange(pad)
        guard let free=pad.drawing.strokes.last else {throw StudyError("missing delayed free stroke")}
        try check(pad.drawing.strokes.count==3 && free.mask==nil && free.transform==one.transform &&
                  free.path.last?.force==one.path.last?.force,"late callback keeps free mode, transform and pressure")
        p.markerLine=false
        tile.canvasViewDidBeginUsingTool(pad)
        tile.canvasViewDidEndUsingTool(pad)
        // The previous contact produced no sample. Its off switch cannot
        // disable a new stroke born during the next, enabled contact.
        p.markerLine=true
        tile.canvasViewDidBeginUsingTool(pad)
        var next=pad.drawing
        next.strokes.append(markerPass(z))
        pad.drawing=next
        tile.canvasViewDidEndUsingTool(pad)
        try check(pad.drawing.strokes.count==4 && pad.drawing.strokes.last?.mask != nil,
                  "an empty contact cannot disable the next stroke")
        for _ in 0..<4 {b.travel(redo:false)}
        try check(pad.drawing.strokes.isEmpty && b.recentEdits.count==history,"marker proof restores the page")
        note("trace","Quick marker passes, delayed delivery, undo and both archives passed")
    }
}
#endif
